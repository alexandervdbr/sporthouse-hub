import { describe, it, expect, vi, beforeEach } from 'vitest'
import { BRIEFING_BUILDER_ENABLED } from '@/lib/features'
import { mergePlannerPushed, plannerDone, plannerUnsent, plannerPushedAfterEdit, briefingPushedAfterEdit } from '@/lib/asana-push-state'

// De API van de klanttools, met een nagemaakte Supabase, Drive en Asana:
//   - gegevens van een klant alleen voor wie die klant mag zien
//   - een map met inhoud verwijderen vraagt hetzelfde recht als een bestand
//   - opnieuw pushen naar Asana maakt niets dubbel aan
//   - de Expert AI krijgt de kennisbank te zien

type Row = Record<string, unknown>
const state = {
  user: null as unknown,
  tables: {} as Record<string, Row[]>,
  adminOnly: ['client_knowledge'],
  writes: [] as { table: string; op: string }[],
  prompt: '',
}

function builder(table: string, admin: boolean) {
  let op = 'select'
  const rows = () => (!admin && state.adminOnly.includes(table) ? [] : state.tables[table] ?? [])
  const q: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'is', 'in', 'not', 'order', 'limit', 'range', 'gte', 'lte']) q[m] = () => q
  for (const w of ['insert', 'update', 'delete', 'upsert']) q[w] = () => { op = w; state.writes.push({ table, op }); return q }
  q.single = q.maybeSingle = async () => ({ data: rows()[0] ?? null, error: null })
  q.then = (resolve: (v: unknown) => void) => resolve({ data: op === 'select' ? rows() : null, error: null })
  return q
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user } }) }, from: (t: string) => builder(t, false) }),
  createAdminClient: () => ({ from: (t: string) => builder(t, true) }),
}))
vi.mock('@/lib/drive-storage', () => ({
  renameDriveFolder: vi.fn(), trashDriveFolder: vi.fn(), moveFile: vi.fn(), trashAndMoveFile: vi.fn(),
  forgetCachedFolder: vi.fn(), downloadFile: vi.fn(),
}))
vi.mock('@/lib/client-files-drive', () => ({ resolveDriveFolderId: async () => 'drive-map' }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { stream: (a: { system: string }) => { state.prompt = a.system; return (async function* () {})() } }
  },
}))

const account = (clients: string[], sections: string[] = []) => ({ email: 'ik@x.be', app_metadata: { permissions: { clients, sections } } })
const post = (body: unknown) => new Request('http://x/', { method: 'POST', body: JSON.stringify(body) })

// Een klant waar de tools van deze tests aan staan.
const CLIENT_ROWS = [{ name: 'K', category: 'klant', client_tools: ['content-planner', 'briefing-builder'].map(tool_id => ({ tool_id, enabled: true })) }]

beforeEach(() => {
  state.user = account([])
  state.tables = { clients: CLIENT_ROWS }
  state.writes = []
  state.prompt = ''
})

describe('klanttoegang', () => {
  const routes = {
    'content-planner/config': () => import('@/app/api/content-planner/config/route'),
    'content-planner/members': () => import('@/app/api/content-planner/members/route'),
    'content-planner/stats': () => import('@/app/api/content-planner/stats/route'),
    'briefing-builder/config': () => import('@/app/api/briefing-builder/config/route'),
    'briefing-builder/members': () => import('@/app/api/briefing-builder/members/route'),
  }
  it.each(Object.entries(routes))('%s: alleen voor wie de klant mag zien', async (naam, load) => {
    // Staat de Briefing Builder in de koelkast, dan is hij dicht voor iedereen.
    const open = naam.startsWith('briefing-builder') && !BRIEFING_BUILDER_ENABLED ? 403 : 200
    const { GET } = await load()
    state.user = account(['a'])
    expect((await GET(new Request('http://x/?clientId=b'))).status).toBe(403)
    expect((await GET(new Request('http://x/?clientId=a'))).status).toBe(open)
  })
})

describe('map verwijderen', () => {
  const remove = async (mode: string) => {
    const { DELETE } = await import('@/app/api/folders/[id]/route')
    return DELETE(new Request(`http://x/?mode=${mode}`, { method: 'DELETE' }), { params: Promise.resolve({ id: 'm' }) })
  }
  const file = (uploaded_by: string, deleted_at: string | null = null) => ({ id: 'f', drive_file_id: null, uploaded_by, deleted_at })
  beforeEach(() => {
    // Eerst de map zelf (single), daarna is ze meteen ook de "submap" — voorkom
    // een eindeloze boom door de lijst leeg te geven zodra ze gelezen is.
    const map = { id: 'm', client_id: 'a', parent_id: null, drive_folder_id: null }
    let keer = 0
    Object.defineProperty(state.tables, 'file_folders', { configurable: true, get: () => (keer++ === 0 ? [map] : []) })
    state.tables.clients = [{ name: 'Klant' }]
  })

  it('weigert de inhoud van iemand anders zonder verwijderrecht', async () => {
    state.tables.files = [file('ander@x.be')]
    expect((await remove('delete')).status).toBe(403)
    expect(state.writes).toEqual([])
  })
  it('mag met eigen bestanden, en telt de prullenbak niet mee', async () => {
    state.tables.files = [file('ik@x.be'), file('ander@x.be', '2026-01-01')]
    expect((await remove('delete')).status).toBe(204)
  })
  it('mag met het recht bestanden_verwijderen', async () => {
    state.user = account([], ['bestanden_verwijderen'])
    state.tables.files = [file('ander@x.be')]
    expect((await remove('delete')).status).toBe(204)
  })
  it('verplaatsen naar boven blijft mogen', async () => {
    state.tables.files = [file('ander@x.be')]
    expect((await remove('move')).status).toBe(204)
  })
})

describe('pushen naar Asana', () => {
  let tasks: string[]
  let failOn: string | null
  beforeEach(() => {
    tasks = []
    failOn = null
    state.tables = {
      content_planner_config: [{ asana_project_gid: '9' }],
      content_planner_members: [{ contact_name: 'PM', contact_email: 'pm@x', roles: ['pm'] }, { contact_name: 'D', contact_email: 'd@x', roles: ['designer'] }],
      clients: [{ ...CLIENT_ROWS[0], name: 'Unibet Experts' }],
    }
    vi.stubGlobal('fetch', async (url: string, init?: { body: string }) => {
      if (url.includes('/users')) return Response.json({ data: [{ gid: '1', email: 'pm@x' }, { gid: '2', email: 'd@x' }] })
      const name = JSON.parse(init!.body).data.name as string
      if (name === failOn) throw new Error('verbinding weg')
      tasks.push(name)
      return Response.json({})
    })
  })
  const push = async (rows: unknown[]) => {
    const { POST } = await import('@/app/api/content-planner/asana-push/route')
    return (await POST(post({ clientId: 'a', rows }))).json()
  }
  const row = { date: '2027-01-05', title: 'Post', designer: 'D' }

  it('maakt bij een tweede poging alleen wat nog ontbrak', async () => {
    failOn = 'UNIBET: Post'
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const eerste = await push([row])
    expect(eerste.results[0].pm.ok).toBe(true)
    expect(eerste.results[0].designer.ok).toBe(false)

    failOn = null
    const pushed = mergePlannerPushed(undefined, eerste.results[0])
    const tweede = await push([{ ...row, pushed }])
    expect(tasks).toEqual(['POSTEN: Post', 'UNIBET: Post'])
    expect(plannerDone(mergePlannerPushed(pushed, tweede.results[0]))).toBe(true)
    expect(state.writes.filter(w => w.table === 'content_planner_push_log')).toHaveLength(1)
  })
  it('een andere designer na de push telt de post niet nog eens', async () => {
    state.tables.content_planner_push_log = [{ id: 'log' }]
    await push([{ ...row, pushed: { pm: true, designer: false } }])
    expect(state.writes.filter(w => w.table === 'content_planner_push_log').map(w => w.op)).toEqual(['update'])
  })
  it('wissen na een push laat staan wat niet volledig verstuurd is', () => {
    const r = (title: string, pushed?: { pm?: boolean; designer?: boolean }) => ({ title, date: '', notes: '', pushed })
    const rows = [r('klaar', { pm: true, designer: true }), r('half', { pm: true, designer: false }), r('nieuw'), r('')]
    expect(plannerUnsent(rows).map(x => x.title)).toEqual(['half', 'nieuw'])
  })
  it('een aangepaste rij kan opnieuw', () => {
    const done = { pm: true, designer: true }
    expect(plannerPushedAfterEdit(done, 'title')).toBeUndefined()
    expect(plannerPushedAfterEdit(done, 'designer')).toEqual({ pm: true, designer: false })
    expect(plannerPushedAfterEdit(done, 'notes')).toEqual(done)
    expect(briefingPushedAfterEdit(true, 'deadline')).toBeUndefined()
    expect(briefingPushedAfterEdit(true, 'open')).toBe(true)
  })
})

describe('Expert AI', () => {
  it('krijgt de kennisbank mee', async () => {
    const { ALL_QUESTIONS } = await import('@/lib/kennisbank-questions')
    vi.stubEnv('ANTHROPIC_API_KEY', 'test')
    state.tables.client_knowledge = [{ question_key: ALL_QUESTIONS[0].key, answer: 'Altijd tutoyeren' }]
    const { POST } = await import('@/app/api/expert/chat/route')
    const res = await POST(post({ clientId: 'a', clientName: 'K', messages: [{ role: 'user', content: 'hoi' }] }) as never)
    await res.text()
    expect(state.prompt).toContain('Altijd tutoyeren')
  })
})
