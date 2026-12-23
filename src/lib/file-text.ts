// De tekst uit een document halen en bewaren (tabel file_texts, migratie 0111),
// zodat de Expert AI ze kan gebruiken zonder telkens naar Drive te gaan.
import type { SupabaseClient } from '@supabase/supabase-js'
import { downloadFile } from '@/lib/drive-storage'

const PLAIN_TYPES = ['txt', 'md', 'csv', 'json', 'xml', 'html']
const OFFICE_TYPES = ['rtf', 'docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']
const READABLE_TYPES = new Set([...PLAIN_TYPES, ...OFFICE_TYPES, 'pdf'])

// Groter gaat enkel als naam mee: het hele bestand moet door het geheugen.
export const MAX_READ_BYTES = 25 * 1024 * 1024
export const MAX_CHARS_PER_FILE = 40_000

export interface TextSource {
  id: string
  client_id: string
  file_type: string | null
  file_size: number | null
  storage_provider: string | null
  drive_file_id: string | null
  storage_path: string | null
}

export type TextStatus = 'read' | 'empty' | 'failed'

export function isReadable(file: { file_type: string | null; file_size: number | null }): boolean {
  return READABLE_TYPES.has((file.file_type ?? '').toLowerCase()) && (file.file_size ?? 0) <= MAX_READ_BYTES
}

export async function extractText(buffer: Buffer, fileType: string): Promise<string> {
  const type = fileType.toLowerCase()
  let text: string
  if (type === 'pdf') {
    // Rechtstreeks de interne lib: de gewone ingang van pdf-parse zoekt een testbestand.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (b: Buffer) => Promise<{ text: string }>
    text = (await pdfParse(buffer)).text
  } else if (OFFICE_TYPES.includes(type)) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { parseOffice } = require('officeparser')
    const ast = await parseOffice(buffer)
    text = typeof ast === 'string' ? ast : (ast.toText?.() ?? '')
  } else {
    text = buffer.toString('utf-8')
  }
  // Postgres weigert het nulteken.
  const clean = text.replaceAll('\u0000', '').replace(/\n{3,}/g, '\n\n').trim()
  return clean.length > MAX_CHARS_PER_FILE
    ? `${clean.slice(0, MAX_CHARS_PER_FILE)}\n…(document ingekort)`
    : clean
}

async function fetchBuffer(admin: SupabaseClient, file: TextSource): Promise<Buffer> {
  if (file.storage_provider === 'drive' && file.drive_file_id) {
    const chunks: Buffer[] = []
    for await (const chunk of await downloadFile(file.drive_file_id)) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks)
  }
  if (!file.storage_path) throw new Error('Bestand heeft geen opslagplaats.')
  const { data, error } = await admin.storage.from('files').download(file.storage_path)
  if (error || !data) throw error ?? new Error('Bestand niet gevonden.')
  return Buffer.from(await data.arrayBuffer())
}

// Leest één bestand en bewaart het resultaat. Gooit nooit: een document dat
// niet te lezen is, mag een upload of een vraag niet laten mislukken. Lukt het
// ophalen niet, dan wordt er niets bewaard en probeert de volgende keer opnieuw.
export async function storeFileText(admin: SupabaseClient, file: TextSource): Promise<TextStatus | null> {
  if (!isReadable(file)) return null
  let buffer: Buffer
  try {
    buffer = await fetchBuffer(admin, file)
  } catch (err) {
    console.error(`Bestand ${file.id} ophalen voor Expert mislukt:`, err)
    return null
  }

  let status: TextStatus
  let content = ''
  try {
    content = await extractText(buffer, file.file_type ?? '')
    status = content ? 'read' : 'empty'
  } catch (err) {
    console.error(`Tekst uit bestand ${file.id} halen mislukt:`, err)
    status = 'failed'
  }

  const { error } = await admin.from('file_texts').upsert({
    file_id: file.id, client_id: file.client_id, status, content, updated_at: new Date().toISOString(),
  })
  if (error) {
    console.error(`Tekst van bestand ${file.id} bewaren mislukt:`, error)
    return null
  }
  return status
}
