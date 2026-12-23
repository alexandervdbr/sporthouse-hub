import { describe, it, expect, vi, beforeEach } from 'vitest'
import { checkQuotes, parseSnippets } from '@/lib/snippets'

const snippet = (quote: string) => ({ quote, reden: '', platform: [], toon: '' })
const TRANSCRIPT = `[00:01:12] Jan: Wij hebben die match verloren,
[00:01:15] ja, op karakter. Dat is één ding.
Els: En de trainer? Die moest gaan.`
const literal = (q: string) => checkQuotes([snippet(q)], TRANSCRIPT)[0].letterlijk

describe('quotes controleren', () => {
  it('kijkt naar de woorden, niet naar leestekens, tijdcodes of sprekers', () => {
    expect(literal('Wij hebben die match verloren — ja, op karakter!')).toBe(true)
    expect(literal('dat is een ding')).toBe(true)
    expect(literal('Dat is één ding. En de trainer?')).toBe(true)
  })
  it('laat een weglating toe, in de juiste volgorde', () => {
    expect(literal('Wij hebben die match verloren […] die moest gaan')).toBe(true)
    expect(literal('Die moest gaan... wij hebben die match verloren')).toBe(false)
  })
  it('merkt een verzonnen of aangepaste quote', () => {
    expect(literal('Wij hebben die match gewonnen')).toBe(false)
    expect(literal('die mat')).toBe(false)
    expect(literal('…')).toBe(false)
  })
})

it('leest de lijst ook na een zin met haakjes', () => {
  expect(parseSnippets('Ik liet [...] weg:\n[{"quote":"A"}]')).toHaveLength(1)
  expect(parseSnippets('[]')).toEqual([])
})

const state = { user: null as unknown, calls: [] as string[], insertError: null as unknown }
function from(table: string) {
  let op = 'select'
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'order', 'limit']) q[m] = () => q
  q.eq = (c: string, v: string) => { if (op === 'delete') state.calls.push(`${c}=${v}`); return q }
  for (const w of ['insert', 'delete']) q[w] = () => { op = w; state.calls.push(w); return q }
  q.single = q.maybeSingle = async () => table === 'clients'
    ? { data: { name: 'K', category: 'podcast', client_tools: [] }, error: null }
    : { data: state.insertError ? null : { id: '1' }, error: state.insertError }
  q.then = (r: (v: unknown) => void) => r({ data: [{ id: '1' }], error: null })
  return q
}
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) }, from }),
  createAdminClient: () => ({ from }),
}))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: async () => ({ content: [{ type: 'text', text: '[{"quote":"hallo"}]' }] }) } } }))
const account = (clients: string[], sections: string[] = []) => ({ email: 'ik@x.be', app_metadata: { permissions: { clients, sections } } })
const route = () => import('@/app/api/snippets/route')
const post = async () => (await route()).POST(new Request('http://x/', { method: 'POST', body: JSON.stringify({ clientId: 'a', transcript: 'Hallo daar' }) }) as never)
const del = async () => (await route()).DELETE(new Request('http://x/?clientId=a&id=1', { method: 'DELETE' }) as never)

describe('snippets bewaren', () => {
  beforeEach(() => { vi.stubEnv('ANTHROPIC_API_KEY', 'test'); Object.assign(state, { user: account(['a']), calls: [], insertError: null }) })

  it('weigert een andere klant', async () => {
    state.user = account(['b'])
    expect((await post()).status).toBe(403)
    expect((await del()).status).toBe(403)
    expect((await (await route()).GET(new Request('http://x/?clientId=a') as never)).status).toBe(403)
    expect(state.calls).toEqual([])
  })
  it('geeft de snippets ook terug als bewaren mislukt', async () => {
    expect((await (await post()).json()).run).toEqual({ id: '1' })
    state.insertError = { message: 'x' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await (await post()).json()).toEqual({ snippets: [{ quote: 'hallo', reden: '', platform: [], toon: '', letterlijk: true }], run: null })
  })
  it('verwijdert alleen eigen zoekbeurten, behalve als admin', async () => {
    await del()
    expect(state.calls).toEqual(['delete', 'id=1', 'client_id=a', 'created_by=ik@x.be'])
    state.calls = []
    state.user = account([], ['beheer'])
    await del()
    expect(state.calls).toEqual(['delete', 'id=1', 'client_id=a'])
  })
})
