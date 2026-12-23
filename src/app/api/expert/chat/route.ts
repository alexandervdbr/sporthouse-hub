import { NextRequest } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import Anthropic from '@anthropic-ai/sdk'
import { DUTCH_DAYS, DUTCH_MONTHS } from '@/lib/planning-config'
import { downloadFile } from '@/lib/drive-storage'
import { formatKennisbank } from '@/lib/kennisbank-questions'
import { fetchAllRows } from '@/lib/planning-paginate'

export const maxDuration = 300
import { hasClientAccess } from '@/lib/auth-permissions'

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of stream) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

// RTF is opmaak, geen tekst: rechtstreeks uitlezen levert \rtf1\ansi… op in
// plaats van de inhoud. officeparser haalt de eigenlijke tekst eruit.
async function toPlainText(buffer: Buffer, fileType: string): Promise<string> {
  if (fileType.toLowerCase() === 'rtf') {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { parseOffice } = require('officeparser')
      const ast = await parseOffice(buffer)
      const text: string = typeof ast === 'string' ? ast : (ast.toText?.() ?? '')
      if (text.trim()) return text
    } catch { /* val terug op ruwe tekst */ }
  }
  return buffer.toString('utf-8')
}

const TEXT_TYPES = ['txt', 'md', 'csv', 'json', 'xml', 'html', 'rtf']

// ─── Helpers ──────────────────────────────────────────────────────────────────

function pad(n: number) { return String(n).padStart(2, '0') }
function toISO(y: number, m: number, d: number) { return `${y}-${pad(m)}-${pad(d)}` }
function daysInMonth(y: number, m: number) { return new Date(y, m, 0).getDate() }

function monthRange(year: number, month: number) {
  return {
    start: toISO(year, month, 1),
    end:   toISO(year, month, daysInMonth(year, month)),
  }
}

function nextMonth(year: number, month: number) {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 }
}

// ─── Planning formatter ───────────────────────────────────────────────────────

type PlanningContextRow = {
  day: number; year: number; month: number; contact_id: string; value: string
  value_pm: string | null
}

// Het rooster met namen erbij: planning_config houdt alleen contact-id's bij.
interface ResolvedDept { name: string; people: { id: string; name: string }[] }

// Het echte rooster uit planning_config. Dat stond hier als DEPARTMENTS uit
// de code — een lijst van 2024 — en die ging zowel naar het teamoverzicht in
// de prompt als naar de groepering van de planning zelf. De AI vertelde dus
// over mensen die er niet meer werken en liet nieuwe collega's weg.
//
// Via de admin-client: planning_config heeft RLS aan zonder policies, dus de
// gebruikersclient leest er niets. Mislukt het, dan blijft de lijst leeg en
// zegt de prompt dat eerlijk — liever dat dan de AI laten vertellen over een
// bezetting uit 2024.
async function fetchRoster(): Promise<ResolvedDept[]> {
  try {
    const admin = createAdminClient()
    const [{ data: cfgRow }, { data: internClients }] = await Promise.all([
      admin.from('planning_config').select('value').eq('key', 'departments').maybeSingle(),
      admin.from('clients').select('id').eq('category', 'intern'),
    ])
    const cfg = cfgRow?.value as { name: string; employees: string[] }[] | null
    const ids = (internClients ?? []).map((c: { id: string }) => c.id)
    if (!Array.isArray(cfg) || cfg.length === 0 || ids.length === 0) return []

    const { data: contacts } = await admin
      .from('contacts').select('id, name').in('client_id', ids)
    const byId = new Map((contacts ?? []).map((c: { id: string; name: string }) => [c.id, c.name]))

    return cfg.map(d => ({
      name: d.name,
      people: d.employees
        .map(id => { const name = byId.get(id); return name ? { id, name } : null })
        .filter((x): x is { id: string; name: string } => x !== null),
    }))
  } catch {
    return []
  }
}

async function fetchPlanningMonth(
  supabase: Awaited<ReturnType<typeof createClient>>,
  year: number,
  month: number,
): Promise<PlanningContextRow[]> {
  try {
    return await fetchAllRows<PlanningContextRow>(() =>
      supabase
        .from('planning_entries')
        .select('day, year, month, contact_id, value, value_pm')
        .eq('year', year)
        .eq('month', month)
        .order('id', { ascending: true })
    )
  } catch {
    return []
  }
}

function formatPlanning(
  entries: PlanningContextRow[],
  dayProjects: { date: string; project_name: string }[],
  year: number,
  month: number,
  roster: ResolvedDept[],
): string {
  if (entries.length === 0) return '(Geen planningsinvoeren voor deze periode.)'

  const projectMap: Record<string, string> = {}
  for (const dp of dayProjects) projectMap[dp.date] = dp.project_name

  // Per dag, per contact. De afdeling staat niet meer op de regel — die komt
  // uit het rooster, net als de naam.
  const byDay: Record<number, Record<string, string>> = {}
  for (const e of entries) {
    if (!e.value?.trim()) continue
    if (!byDay[e.day]) byDay[e.day] = {}
    // Halve dag: beide helften, zodat de AI niet denkt dat iemand de hele
    // dag afwezig is.
    byDay[e.day][e.contact_id] = e.value_pm?.trim()
      ? `VM ${e.value} · NM ${e.value_pm}`
      : e.value
  }

  const days = Object.keys(byDay).map(Number).sort((a, b) => a - b)
  if (days.length === 0) return '(Geen planningsinvoeren voor deze periode.)'

  const lines: string[] = [`### ${DUTCH_MONTHS[month - 1]} ${year}`]
  for (const day of days) {
    const date = new Date(year, month - 1, day)
    const dayName = DUTCH_DAYS[date.getDay()]
    const iso = toISO(year, month, day)
    const project = projectMap[iso]
    const header = `**${dayName} ${day} ${DUTCH_MONTHS[month - 1]}**${project ? ` — ${project}` : ''}`
    lines.push(header)

    for (const dept of roster) {
      const parts = dept.people
        .map(p => { const v = byDay[day][p.id]; return v ? `${p.name}: ${v}` : null })
        .filter((x): x is string => x !== null)
      if (parts.length === 0) continue
      lines.push(`  ${dept.name}: ${parts.join(', ')}`)
    }
  }
  return lines.join('\n')
}

// ─── Equipment formatter ──────────────────────────────────────────────────────

function formatEquipment(
  equipment: { id: string; name: string; category: string }[],
  reservations: { equipment_id: string; date: string; reserved_by: string; project: string | null }[],
  year: number,
  month: number,
): string {
  if (equipment.length === 0) return '(Geen materiaal gevonden.)'

  const resByEquip: Record<string, { date: string; reserved_by: string; project: string | null }[]> = {}
  for (const r of reservations) {
    if (!resByEquip[r.equipment_id]) resByEquip[r.equipment_id] = []
    resByEquip[r.equipment_id].push(r)
  }

  const lines: string[] = [`### ${DUTCH_MONTHS[month - 1]} ${year}`]

  const byCategory: Record<string, typeof equipment> = {}
  for (const item of equipment) {
    if (!byCategory[item.category]) byCategory[item.category] = []
    byCategory[item.category].push(item)
  }

  for (const [cat, items] of Object.entries(byCategory)) {
    lines.push(`**${cat}**`)
    for (const item of items) {
      const res = resByEquip[item.id] ?? []
      if (res.length === 0) {
        lines.push(`  ${item.name}: volledig vrij`)
      } else {
        const resParts = res
          .sort((a, b) => a.date.localeCompare(b.date))
          .map(r => {
            const d = new Date(r.date + 'T12:00')
            const label = `${d.getDate()} ${DUTCH_MONTHS[d.getMonth()]}`
            return `${label} door ${r.reserved_by}${r.project ? ` (${r.project})` : ''}`
          })
        lines.push(`  ${item.name}: bezet op ${resParts.join('; ')}`)
      }
    }
  }
  return lines.join('\n')
}

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Niet ingelogd.', { status: 401 })

  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'your_anthropic_api_key') {
    return new Response('NO_API_KEY', { status: 402 })
  }

  const { clientId, clientName, messages } = await request.json()
  if (!clientId || !messages?.length) {
    return new Response('Ongeldige aanvraag.', { status: 400 })
  }
  if (!hasClientAccess(user, clientId)) return new Response('Geen toegang tot deze klant.', { status: 403 })

  const now   = new Date()
  const curY  = now.getFullYear()
  const curM  = now.getMonth() + 1
  const nxt   = nextMonth(curY, curM)
  const cur   = monthRange(curY, curM)
  const next  = monthRange(nxt.year, nxt.month)

  // ── Fetch all data in parallel ─────────────────────────────────────────────
  const [
    { data: files },
    planningCur,
    planningNxt,
    roster,
    { data: equipmentList },
    { data: resCur },
    { data: resNxt },
    { data: dayProjCur },
    { data: dayProjNxt },
  ] = await Promise.all([
    supabase.from('files').select('id, filename, description, file_type, storage_path, storage_provider, drive_file_id').eq('client_id', clientId).is('deleted_at', null).order('created_at'),
    // Gepagineerd: een drukke maand gaat over de duizend rijen die Supabase
    // standaard teruggeeft, en de AI kreeg dan een afgekapte planning mee
    // zonder dat iets dat liet zien — en antwoordde er even zelfzeker over.
    // Bij een leesfout liever een lege planning dan een kapot gesprek, net
    // zoals het hiervoor ging. Zie src/lib/planning-paginate.ts.
    fetchPlanningMonth(supabase, curY, curM),
    fetchPlanningMonth(supabase, nxt.year, nxt.month),
    fetchRoster(),
    // TODO(#237): leest nog de oude, bevroren materiaaltabellen (equipment,
    // equipment_reservations, day_projects). Omzetten naar gear_*:
    // https://github.com/alexandervdbr/sporthouse-hub/issues/237
    supabase.from('equipment').select('id, name, category').order('category').order('name'),
    supabase.from('equipment_reservations').select('equipment_id, date, reserved_by, project').gte('date', cur.start).lte('date', cur.end),
    supabase.from('equipment_reservations').select('equipment_id, date, reserved_by, project').gte('date', next.start).lte('date', next.end),
    supabase.from('day_projects').select('date, project_name').gte('date', cur.start).lte('date', cur.end),
    supabase.from('day_projects').select('date, project_name').gte('date', next.start).lte('date', next.end),
  ])

  // Kennisbank: de antwoorden op de vaste vragenlijst. Dit is het meest
  // gerichte wat de AI over een klant kan weten — tone of voice, verboden
  // onderwerpen, doelgroep — dus het staat vooraan in de prompt.
  let kennisbankBlock = '(Nog niet ingevuld voor deze klant.)'
  try {
    // Via de admin-client: client_knowledge heeft alleen een policy voor de
    // service role, dus de gebruikersclient leest er niets en de AI dacht dat
    // de kennisbank leeg was. De toegang tot de klant is hierboven al
    // gecontroleerd.
    const { data: knowledge, error: knowledgeError } = await createAdminClient()
      .from('client_knowledge')
      .select('question_key, answer, title, sort_order')
      .eq('client_id', clientId)
    if (knowledgeError) {
      console.error('Kennisbank lezen mislukt:', knowledgeError)
      kennisbankBlock = '(De kennisbank kon niet geladen worden.)'
    }
    if (knowledge?.length) {
      const answers: Record<string, string> = {}
      const sections: { key: string; title: string; answer: string; sort_order: number }[] = []
      for (const row of knowledge) {
        if (row.question_key.startsWith('custom:')) {
          sections.push({
            key: row.question_key,
            title: row.title ?? '',
            answer: row.answer,
            sort_order: row.sort_order ?? 0,
          })
        } else {
          answers[row.question_key] = row.answer
        }
      }
      kennisbankBlock = formatKennisbank(answers, sections) || kennisbankBlock
    }
  } catch { /* tabel bestaat nog niet */ }

  // ── Build files context ────────────────────────────────────────────────────
  let docsBlock = ''
  if (files && files.length > 0) {
    const parts = await Promise.all(files.map(async (f) => {
      const header = `### ${f.filename}${f.description ? ` — ${f.description}` : ''}`
      if (TEXT_TYPES.includes(f.file_type.toLowerCase())) {
        try {
          // Sinds de verhuizing naar Drive heeft het merendeel van de bestanden
          // geen storage_path meer; die stonden hier stil als lege verwijzing.
          let buffer: Buffer | null = null
          if (f.storage_provider === 'drive' && f.drive_file_id) {
            buffer = await streamToBuffer(await downloadFile(f.drive_file_id))
          } else if (f.storage_path) {
            const { data: blob } = await supabase.storage.from('files').download(f.storage_path)
            if (blob) buffer = Buffer.from(await blob.arrayBuffer())
          }
          if (buffer) {
            const text = await toPlainText(buffer, f.file_type)
            const trimmed = text.length > 20000 ? text.slice(0, 20000) + '\n...(bestand ingekort)' : text
            return `${header}\n${trimmed}`
          }
        } catch { /* fall through */ }
      }
      return `${header}\n(Bestandstype: ${f.file_type.toUpperCase()}${f.description ? ` — ${f.description}` : ''})`
    }))
    docsBlock = parts.join('\n\n---\n\n')
  } else {
    docsBlock = '(Nog geen bestanden geüpload voor deze klant.)'
  }

  // ── Build planning context ─────────────────────────────────────────────────
  const planningBlock = [
    formatPlanning(planningCur, dayProjCur ?? [], curY, curM, roster),
    formatPlanning(planningNxt, dayProjNxt ?? [], nxt.year, nxt.month, roster),
  ].join('\n\n')

  // ── Build materiaal context ────────────────────────────────────────────────
  const materiaalBlock = [
    formatEquipment(equipmentList ?? [], resCur ?? [], curY, curM),
    formatEquipment(equipmentList ?? [], resNxt ?? [], nxt.year, nxt.month),
  ].join('\n\n')

  // ── Build team overview ────────────────────────────────────────────────────
  const teamBlock = roster.length > 0
    ? roster.map(d => `- **${d.name}**: ${d.people.map(p => p.name).join(', ')}`).join('\n')
    : '(Teamoverzicht niet beschikbaar.)'

  const systemPrompt = `Je bent de Expert AI voor ${clientName}, een klant van SporthouseGroup — een Belgisch sport marketing en media bedrijf.
Je hebt live toegang tot de personeelsplanning, materiaalplanning en bestanden van het platform. Vandaag is het ${now.toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.

---

## TEAM STRUCTUUR

${teamBlock}

---

## PERSONEELSPLANNING (huidige & volgende maand)

${planningBlock}

---

## MATERIAALPLANNING (huidige & volgende maand)

${materiaalBlock}

---

## KENNISBANK van ${clientName}

${kennisbankBlock}

---

## BESTANDEN & DOCUMENTEN voor ${clientName}

${docsBlock}

---

INSTRUCTIES:
- Beantwoord altijd in het Nederlands
- Je hebt actuele data van de planning en het materiaal — gebruik die actief bij vragen
- De kennisbank beschrijft hoe deze klant communiceert; volg die tone of voice en respecteer wat er niet mag
- Bij vragen over beschikbaarheid: kijk in de planningdata en geef een concreet antwoord
- Bij vragen over materiaal: kijk welke items vrij of bezet zijn op de gevraagde datum
- Help met concepten, briefings, content, strategie en planningsvragen
- Wees specifiek en actionable — geen vage antwoorden
- Als iets niet in de data staat, zeg dat eerlijk

OPMAAK:
- Gebruik markdown: koppen (## en ###), vet voor kernpunten, lijsten voor overzichten
- Schrijf helder en direct, zonder onnodige omhaal`

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  const contextMessages = messages.slice(-30) as Anthropic.MessageParam[]

  const stream = anthropic.messages.stream({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096,
    system: systemPrompt,
    messages: contextMessages,
  })

  const encoder = new TextEncoder()
  const readable = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
            controller.enqueue(encoder.encode(chunk.delta.text))
          }
        }
      } catch (err) {
        console.error('Expert chat stream error:', err)
        controller.enqueue(encoder.encode('\n\n⚠️ Er ging iets mis. Probeer opnieuw.'))
      } finally {
        controller.close()
      }
    },
  })

  return new Response(readable, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' },
  })
}
