import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { VERGADERINGEN_ENABLED } from '@/lib/features'

// Een uitgezette tool is ook via de API dicht, vergaderingen vragen het recht
// 'vergaderingen', en de Copy Generator krijgt de kennisbank mee.

type Row = Record<string, unknown>
const state = { user: null as unknown, tables: {} as Record<string, Row[]>, error: null as unknown, prompt: '', sent: [] as string[], chunks: [] as unknown[], writes: [] as string[] }

function from(table: string) {
  let op = 'select'
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'is', 'order', 'limit', 'ilike', 'gte', 'lte']) q[m] = () => q
  for (const w of ['insert', 'delete']) q[w] = () => { op = w; state.writes.push(`${w} ${table}`); return q }
  const error = () => (table === 'clients' ? state.error : null)
  q.single = q.maybeSingle = async () => ({ data: state.tables[table]?.[0] ?? null, error: error() })
  q.then = (resolve: (v: unknown) => void) => resolve({ data: op === 'select' ? state.tables[table] ?? [] : null, error: error() })
  return q
}
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) }, from }),
  createAdminClient: () => ({ from }),
}))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from }) }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    beta = { messages: { stream: (a: { system: string; messages: { content: string }[] }) => {
      state.prompt = a.system
      state.sent = a.messages.map(m => m.content)
      return (async function* () { yield* state.chunks })()
    } } }
    messages = {
      create: async () => ({ content: [{ type: 'text', text: 'samenvatting' }] }),
    }
  },
}))

const account = (sections: string[], clients: string[] = []) => ({ email: 'ik@x.be', app_metadata: { permissions: { sections, clients } } })
const client = (tools: Record<string, boolean> = {}, category = 'klant') =>
  [{ name: 'K', category, client_tools: Object.entries(tools).map(([tool_id, enabled]) => ({ tool_id, enabled })) }]
const post = (body: unknown) => new Request('http://x/', { method: 'POST', body: JSON.stringify(body) }) as never

const answer = (text: string, stop_reason = 'end_turn') => [
  { type: 'content_block_delta', delta: { type: 'text_delta', text } },
  { type: 'message_delta', delta: { stop_reason } },
]

beforeEach(() => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  Object.assign(state, { user: account([]), tables: { clients: client() }, error: null, prompt: '', sent: [], chunks: answer('1. Hallo'), writes: [] })
})

describe('clientToolOff', () => {
  const check = async (tool: string) => (await (await import('@/lib/client-tools-server')).clientToolOff('c', tool))?.status ?? 'open'

  it('volgt de standaard en de keuze van de admin', async () => {
    expect(await check('copy')).toBe('open')
    expect(await check('giveaway')).toBe(403)
    state.tables.clients = client({ copy: false, giveaway: true })
    expect(await check('copy')).toBe(403)
    expect(await check('giveaway')).toBe('open')
    state.tables.clients = client({}, 'podcast')
    expect(await check('snippets')).toBe('open')
  })
  it('blijft dicht bij een onbekende klant of een leesfout', async () => {
    state.tables.clients = []
    expect(await check('copy')).toBe(403)
    state.error = { message: 'x' }
    expect(await check('copy')).toBe(500)
  })
})

describe('copy', () => {
  const generate = async () => (await import('@/app/api/copy/route')).POST(post({ clientId: 'c', clientName: 'K', messages: [], brief: 'b' }))

  it('weigert als de tool uit staat', async () => {
    state.tables.clients = client({ copy: false })
    expect((await generate()).status).toBe(403)
    expect(state.prompt).toBe('')
  })
  it('krijgt de kennisbank mee, en zwijgt erover als die leeg is', async () => {
    await (await generate()).text()
    expect(state.prompt).not.toMatch(/afspraken/i)
    state.tables.client_knowledge = [{ question_key: 'custom:1', title: 'Verboden', answer: 'Geen gokwoorden', sort_order: 0 }]
    await (await generate()).text()
    expect(state.prompt).toContain('Geen gokwoorden')
    expect(state.prompt).toContain('OVERIGE AFSPRAKEN')
  })
  it('stuurt het hele gesprek mee, met vaste feedback', async () => {
    const { POST } = await import('@/app/api/copy/route')
    state.tables.copy_feedback = [{ feedback: 'Nooit met een vraag beginnen', example: null }]
    const res = await POST(post({ clientId: 'c', clientName: 'K', messages: [{ role: 'user', content: 'Derby' }, { role: 'assistant', content: '1. A' }, { role: 'user', content: 'Korter' }] }))
    expect(await res.text()).toBe('1. Hallo')
    expect(state.sent).toEqual(['Brief: Derby\n\nGenereer 10 copy-opties.', '1. A', 'Korter'])
    expect(state.prompt).toContain('Nooit met een vraag beginnen')
  })
  it('breekt af bij een leeg of geweigerd antwoord, en weigert een lege brief', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    for (const chunks of [[], answer('half', 'refusal')]) {
      state.chunks = chunks
      await expect((await generate()).text()).rejects.toThrow()
    }
    quiet.mockRestore()
    const { POST } = await import('@/app/api/copy/route')
    expect((await POST(post({ clientId: 'c', clientName: 'K', messages: [], brief: ' ' }))).status).toBe(400)
  })
})

describe('vaste feedback', () => {
  const run = async (feedback = 'Korter') => {
    const { POST, DELETE } = await import('@/app/api/copy/feedback/route')
    return [
      (await POST(post({ clientId: 'c', feedback }))).status,
      (await DELETE(new Request('http://x/?clientId=c&id=1', { method: 'DELETE' }) as never)).status,
    ]
  }
  it('vraagt het recht op stijlvoorbeelden, de klant en een actieve tool', async () => {
    expect(await run()).toEqual([403, 403])
    state.user = account(['stijlvoorbeelden'], ['anders'])
    expect(await run()).toEqual([403, 403])
    state.user = account(['stijlvoorbeelden'])
    state.tables.clients = client({ copy: false })
    expect(await run()).toEqual([403, 403])
    expect(state.writes).toEqual([])
    state.tables.clients = client()
    expect(await run()).toEqual([200, 200])
    expect(state.writes).toEqual(['insert copy_feedback', 'delete copy_feedback'])
  })
  it('weigert lege en te lange feedback', async () => {
    state.user = account(['stijlvoorbeelden'])
    expect((await run('  '))[0]).toBe(400)
    expect((await run('x'.repeat(1001)))[0]).toBe(400)
  })
})

it('vergaderingen staan in de koelkast: dicht voor iedereen, ook met het recht of als admin', async () => {
  const { MANAGEABLE_TOOLS } = await import('@/lib/client-tools')
  expect(MANAGEABLE_TOOLS.some(t => t.id === 'meetings')).toBe(VERGADERINGEN_ENABLED)
  if (VERGADERINGEN_ENABLED) return
  const { GET, POST } = await import('@/app/api/meetings/route')
  state.tables.clients = client({ meetings: true })
  for (const user of [account(['vergaderingen']), account(['beheer'])]) {
    state.user = user
    expect((await GET(new Request('http://x/?clientId=c') as never)).status).toBe(403)
    expect((await POST(post({ clientId: 'c', title: 't', transcription: 'x' }))).status).toBe(403)
  }
  expect(state.writes).toEqual([])
})

// Blijft gelden voor als de tool terugkomt.
describe.runIf(VERGADERINGEN_ENABLED)('vergaderingen', () => {
  const statuses = async () => {
    const meetings = await import('@/app/api/meetings/route')
    const { POST: summarize } = await import('@/app/api/meetings/summarize/route')
    return Promise.all([
      meetings.GET(new Request('http://x/?clientId=c') as never),
      meetings.POST(post({ clientId: 'c', title: 't', transcription: 'x' })),
      meetings.DELETE(new Request('http://x/?id=1', { method: 'DELETE' }) as never),
      summarize(post({ clientId: 'c', transcription: 'x' })),
    ].map(async r => (await r).status))
  }
  beforeEach(() => { state.tables.meetings = [{ id: '1', client_id: 'c', created_by: 'ik@x.be' }] })

  it('weigert zonder het recht', async () => {
    expect(await statuses()).toEqual([403, 403, 403, 403])
    expect(state.writes).toEqual([])
  })
  it('werkt met het recht, voor een admin en voor een account zonder instellingen', async () => {
    for (const user of [account(['vergaderingen']), account(['beheer']), { email: 'ik@x.be', app_metadata: {} }]) {
      state.user = user
      expect(await statuses()).toEqual([200, 200, 200, 200])
    }
  })
  it('weigert een andere klant en een uitgezette tool', async () => {
    state.user = account(['vergaderingen'], ['anders'])
    expect(await statuses()).toEqual([403, 403, 403, 403])
    state.user = account(['vergaderingen'])
    state.tables.clients = client({ meetings: false })
    expect(await statuses()).toEqual([403, 403, 403, 403])
  })
})

it('elke toolroute die klanttoegang controleert, controleert ook of de tool aan staat', () => {
  const api = join(process.cwd(), 'src/app/api')
  const dirs = ['biocartis', 'briefing-builder', 'calendar', 'club-lookup', 'content-planner', 'copy', 'expert', 'files', 'folders', 'giveaways', 'liveshift', 'meetings', 'snippets']
  // Per tegel opgevraagd; zie clientToolOff.
  const skip = ['files/thumbnail/route.ts', 'files/poster/route.ts']
  const missing = dirs.flatMap(d => readdirSync(join(api, d), { recursive: true }).map(f => `${d}/${f}`))
    .filter(f => f.endsWith('route.ts') && !skip.includes(f))
    .filter(f => {
      const code = readFileSync(join(api, f), 'utf8')
      const count = (name: string) => code.split(`${name}(`).length - 1
      return count('clientToolOff') < count('hasClientAccess')
    })
  expect(missing).toEqual([])
})
