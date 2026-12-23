import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mergeRows, rowsToImport, type PlannerRow } from '@/lib/planner-rows'

const row = (id: string, over: Partial<PlannerRow> = {}): PlannerRow => ({ id, date: '2027-01-05', title: `Post ${id}`, designer: 'D', notes: '', notesOpen: false, ...over })
const none = { edits: {}, deleted: new Set<string>(), known: new Set<string>(), touched: new Set<string>() }

describe('scherm en server samenvoegen', () => {
  it('neemt andermans wijziging over, maar niet over wat je net typte', () => {
    const { rows } = mergeRows([row('a', { title: 'Mijn titel', notesOpen: true })], [{ id: 'a', date: '2027-01-05', title: 'Oud', designer: 'D', notes: 'van collega' }],
      { ...none, known: new Set(['a']), edits: { a: { title: 'Mijn titel' } } })
    expect(rows).toEqual([row('a', { title: 'Mijn titel', notes: 'van collega', notesOpen: true })])
  })
  it('toont nieuwe posts boven de lege rijen en verwijderde posts niet meer', () => {
    const empty = row('leeg', { title: '', date: '' })
    const { rows } = mergeRows([row('a'), row('weg'), empty], [row('a'), row('nieuw'), row('net-verwijderd')],
      { ...none, known: new Set(['a', 'weg']), deleted: new Set(['net-verwijderd']) })
    expect(rows.map(r => r.id)).toEqual(['a', 'nieuw', 'leeg'])
  })
  it('laat een post waar je in typt niet verdwijnen als een collega ze verwijdert', () => {
    const res = mergeRows([row('a')], [], { ...none, known: new Set(['a']), touched: new Set(['a']) })
    expect(res).toEqual({ rows: [row('a')], revived: ['a'] })
  })
})

describe('oude planning uit de browser', () => {
  const run = (saved: unknown) => rowsToImport(saved, [row('x', { title: 'Bestaat al' })], '2027-01-04').map(r => r.title)
  it('neemt mee wat nog telt', () => {
    const done = { pm: true, designer: true }
    expect(run([
      row('1'), row('2', { title: ' bestaat al ' }), row('3', { title: '', date: '' }),
      row('4', { title: 'Voorbij', date: '2026-12-01', pushed: done }), row('5', { title: 'Komt nog', pushed: done }),
      row('6', { title: 'Oud maar niet verstuurd', date: '2026-12-01' }), null,
    ])).toEqual(['Post 1', 'Komt nog', 'Oud maar niet verstuurd'])
  })
  it('kan tegen kapotte opslag', () => { expect(run(null)).toEqual([]); expect(run({})).toEqual([]) })
})

const state = { user: null as unknown, error: null as unknown, calls: [] as [string, unknown][], enabled: true }
function from(table: string) {
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'in']) q[m] = () => q
  for (const w of ['upsert', 'update', 'delete']) q[w] = (v: unknown) => { state.calls.push([w, v]); return q }
  q.single = q.maybeSingle = async () => ({ data: { name: 'K', category: 'klant', client_tools: [{ tool_id: 'content-planner', enabled: state.enabled }] }, error: null })
  q.then = (r: (v: unknown) => void) => r({ data: table === 'content_planner_rows' ? [{ id: ID, post_date: null, title: 'T', designer: '', notes: '', pushed_pm: true, pushed_designer: false }] : [], error: table === 'content_planner_rows' ? state.error : null })
  return q
}
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) }, from }),
  createAdminClient: () => ({ from }),
}))
const ID = '11111111-1111-4111-8111-111111111111'
const load = () => import('@/app/api/content-planner/rows/route')
const put = async (body: object) => (await load()).PUT(new Request('http://x/', { method: 'PUT', body: JSON.stringify({ clientId: 'a', ...body }) }))
const get = async () => (await load()).GET(new Request('http://x/?clientId=a'))

describe('api van de gedeelde planning', () => {
  beforeEach(() => { Object.assign(state, { user: { email: 'ik@x.be', app_metadata: { permissions: { clients: ['a'], sections: [] } } }, error: null, calls: [], enabled: true }) })

  it('alleen voor wie de klant mag zien, en als de tool aan staat', async () => {
    expect((await put({ clientId: 'b', deleted: [ID] })).status).toBe(403)
    state.enabled = false
    expect((await put({ deleted: [ID] })).status).toBe(403)
    expect((await get()).status).toBe(403)
    state.user = null
    expect((await get()).status).toBe(401)
    expect(state.calls).toEqual([])
  })
  it('zegt het als de migratie nog niet gedraaid is, en meldt een echte fout', async () => {
    state.error = { code: 'PGRST205' }
    expect(await (await get()).json()).toEqual({ shared: false, rows: [] })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    state.error = { code: '08006' }
    expect((await get()).status).toBe(500)
  })
  it('schrijft alleen gewijzigde velden, en weet wat opnieuw verstuurd moet', async () => {
    const res = await put({ edits: { [ID]: { notes: 'n', pushed: { pm: true }, client_id: 'b' } } })
    expect(await res.json()).toEqual({ shared: true, rows: [{ id: ID, date: '', title: 'T', designer: '', notes: '', pushed: { pm: true, designer: false } }] })
    const written = async (edit: object) => { state.calls = []; await put({ edits: { [ID]: edit } }); const { updated_at, updated_by, ...rest } = state.calls[0][1] as Record<string, unknown>; void updated_at; void updated_by; return rest }
    expect(await written({ notes: 'n', client_id: 'b' })).toEqual({ notes: 'n' })
    expect(await written({ designer: 'E' })).toEqual({ designer: 'E', pushed_designer: false })
    expect(await written({ date: '' })).toEqual({ post_date: null, pushed_pm: false, pushed_designer: false })
  })
  it('weigert ongeldige id’s', async () => {
    expect((await put({ deleted: ['x'] })).status).toBe(400)
    expect(state.calls).toEqual([])
  })
})
