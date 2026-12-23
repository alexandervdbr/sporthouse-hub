// Wat de Expert AI over de bestanden van een klant weet: een lijst van alles
// wat er staat (met map, zodat ze ernaar kan verwijzen) en de tekst van de
// documenten die te lezen zijn.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/planning-paginate'
import { isReadable, storeFileText, type TextSource, type TextStatus } from '@/lib/file-text'

const MAX_CHARS_TOTAL = 150_000
const MAX_DOCUMENTS = 40
const MAX_LISTED = 800
// Documenten van vóór deze functie worden bij het eerste gebruik ingelezen.
const MAX_NEW_PER_CALL = 20
const READ_AT_ONCE = 4

export interface ExpertFile extends TextSource {
  filename: string
  description: string | null
  folder_id: string | null
  created_at: string
}
export interface ExpertFolder { id: string; name: string; parent_id: string | null }

export interface ExpertFiles {
  // Nieuwste eerst. De plaats in deze lijst is het nummer dat de AI gebruikt.
  files: ExpertFile[]
  folders: ExpertFolder[]
  readIds: Set<string>
}

export async function loadExpertFiles(admin: SupabaseClient, clientId: string): Promise<ExpertFiles> {
  const [files, folders] = await Promise.all([
    fetchAllRows<ExpertFile>(() => admin.from('files')
      .select('id, client_id, filename, description, file_type, file_size, folder_id, created_at, storage_provider, drive_file_id, storage_path')
      .eq('client_id', clientId).is('deleted_at', null).order('id')),
    fetchAllRows<ExpertFolder>(() => admin.from('file_folders')
      .select('id, name, parent_id').eq('client_id', clientId).order('id')),
  ])
  files.sort((a, b) => b.created_at.localeCompare(a.created_at))

  const status = new Map<string, TextStatus>()
  try {
    const rows = await fetchAllRows<{ file_id: string; status: TextStatus }>(() => admin.from('file_texts')
      .select('file_id, status').eq('client_id', clientId).order('file_id'))
    for (const r of rows) status.set(r.file_id, r.status)
  } catch (err) {
    // Bv. migratie 0111 nog niet gedraaid: dan enkel de namen.
    console.error('Bestandsteksten lezen mislukt:', err)
    return { files, folders, readIds: new Set() }
  }

  const missing = files.filter(f => isReadable(f) && !status.has(f.id)).slice(0, MAX_NEW_PER_CALL)
  for (let i = 0; i < missing.length; i += READ_AT_ONCE) {
    await Promise.all(missing.slice(i, i + READ_AT_ONCE).map(async f => {
      const result = await storeFileText(admin, f)
      if (result) status.set(f.id, result)
    }))
  }
  return { files, folders, readIds: new Set(files.filter(f => status.get(f.id) === 'read').map(f => f.id)) }
}

export async function loadTexts(admin: SupabaseClient, { files, readIds }: ExpertFiles): Promise<Map<string, string>> {
  const ids = files.filter(f => readIds.has(f.id)).slice(0, MAX_DOCUMENTS).map(f => f.id)
  if (!ids.length) return new Map()
  const { data, error } = await admin.from('file_texts').select('file_id, content').in('file_id', ids)
  if (error) console.error('Bestandsteksten ophalen mislukt:', error)
  return new Map((data ?? []).map((r: { file_id: string; content: string }) => [r.file_id, r.content]))
}

function folderPath(folders: Map<string, ExpertFolder>, id: string | null): string {
  const names: string[] = []
  const seen = new Set<string>()
  for (let f = id ? folders.get(id) : undefined; f && !seen.has(f.id); f = f.parent_id ? folders.get(f.parent_id) : undefined) {
    seen.add(f.id)
    names.unshift(f.name)
  }
  return names.join(' / ') || 'Hoofdmap'
}

export function filesPrompt({ files, folders }: ExpertFiles, texts: Map<string, string>): string {
  if (!files.length) return '(Nog geen bestanden geüpload voor deze klant.)'

  let left = MAX_CHARS_TOTAL
  const documents: string[] = []
  const included = new Set<string>()
  files.forEach((f, i) => {
    const text = texts.get(f.id)
    if (!text || text.length > left) return
    left -= text.length
    included.add(f.id)
    documents.push(`<document nummer="${i + 1}" naam="${f.filename.replaceAll('"', "'")}">\n${text}\n</document>`)
  })

  const byId = new Map(folders.map(f => [f.id, f]))
  const byFolder = new Map<string, string[]>()
  files.slice(0, MAX_LISTED).forEach((f, i) => {
    const path = folderPath(byId, f.folder_id)
    const line = `- ${i + 1}: ${f.filename}${f.description ? ` — ${f.description}` : ''}${included.has(f.id) ? ' [inhoud hieronder]' : ''}`
    byFolder.set(path, [...(byFolder.get(path) ?? []), line])
  })
  const list = [...byFolder].map(([path, lines]) => `Map: ${path}\n${lines.join('\n')}`)
  if (files.length > MAX_LISTED) list.push(`(En nog ${files.length - MAX_LISTED} oudere bestanden die hier niet staan.)`)

  return [
    '### Alle bestanden (nummer: naam)',
    list.join('\n\n'),
    ...(documents.length ? ['### Inhoud van de gelezen documenten', documents.join('\n\n')] : []),
  ].join('\n\n')
}

// De AI verwijst met [naam](bestand:12). Dat wordt hier een echte link, terwijl
// het antwoord binnenstroomt. Een onbekend nummer gaat naar de bestandenpagina,
// zodat een verzonnen verwijzing nooit een kapotte link geeft.
const OPENING = '](bestand:'

export function fileLinker(clientId: string, files: { id: string; folder_id: string | null }[]) {
  let held = ''
  const link = (n: string) => {
    const file = files[Number(n) - 1]
    const query = file ? `?${new URLSearchParams({ ...(file.folder_id ? { folder: file.folder_id } : {}), file: file.id })}` : ''
    return `](/clients/${clientId}/files${query})`
  }
  return {
    push(chunk: string): string {
      const text = (held + chunk).replace(/\]\(bestand:\s*(\d+)\)/g, (_, n) => link(n))
      // Een link die nog niet volledig binnen is, wacht op de rest.
      const at = text.lastIndexOf(']')
      const tail = at === -1 ? '' : text.slice(at)
      const partial = !!tail && (OPENING.startsWith(tail) || /^\]\(bestand:\s*\d*$/.test(tail))
      held = partial ? tail : ''
      return partial ? text.slice(0, at) : text
    },
    flush(): string {
      const rest = held
      held = ''
      return rest
    },
  }
}
