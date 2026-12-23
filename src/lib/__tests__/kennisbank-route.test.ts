import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ALL_QUESTIONS } from '@/lib/kennisbank-questions'

const saved: Record<string, unknown>[][] = []
const db = { rows: [] as Record<string, unknown>[], error: null as unknown }
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { email: 'ik@x.be', app_metadata: { permissions: { sections: ['beheer'] } } } } }) } }),
  createAdminClient: () => ({ from: () => ({
    select: () => ({ eq: () => ({
      in: async () => ({ data: db.rows, error: db.error }),
      then: (r: (v: unknown) => void) => r({ data: db.rows, error: db.error }),
    }) }),
    upsert: async (rows: Record<string, unknown>[]) => { saved.push(rows); return { error: null } },
  }) }),
}))

describe('kennisbank opslaan', () => {
  beforeEach(() => { saved.length = 0 })

  // Supabase vult in één upsert null in voor kolommen die een rij mist en een
  // andere rij wel heeft; sort_order mag niet null zijn.
  it('geeft vaste vragen en eigen secties dezelfde kolommen', async () => {
    const { PUT } = await import('@/app/api/kennisbank/route')
    const res = await PUT(new Request('http://x/', {
      method: 'PUT',
      body: JSON.stringify({
        clientId: 'c',
        answers: { [ALL_QUESTIONS[0].key]: ' Positief ' },
        sections: [{ key: 'custom:1', title: 'Embargo', answer: 'Vrijdag', sort_order: 3 }],
      }),
    }) as never)
    expect(res.status).toBe(200)
    const [question, section] = saved[0]
    expect(Object.keys(question).sort()).toEqual(Object.keys(section).sort())
    expect(question).toMatchObject({ answer: 'Positief', title: null, sort_order: 0 })
    expect(section).toMatchObject({ title: 'Embargo', sort_order: 3 })
  })
})

describe('kennisbank met twee tegelijk', () => {
  const [q1, q2] = ALL_QUESTIONS
  const row = { question_key: q1.key, answer: 'Van collega', title: null, updated_at: '2026-12-01T10:00:00.123+00:00', updated_by: 'collega@x.be' }
  beforeEach(() => { saved.length = 0; Object.assign(db, { rows: [row], error: null }) })
  const put = async (base: Record<string, string>, answers: Record<string, string>) => {
    const { PUT } = await import('@/app/api/kennisbank/route')
    return (await PUT(new Request('http://x/', { method: 'PUT', body: JSON.stringify({ clientId: 'c', answers, base }) }) as never)).json()
  }

  it('overschrijft het antwoord van een collega niet, en bewaart de rest wel', async () => {
    const res = await put({ [q1.key]: '2026-11-01T00:00:00Z' }, { [q1.key]: 'Van mij', [q2.key]: 'Nieuw' })
    expect(res.conflicts).toEqual([row])
    expect(saved[0].map(r => r.question_key)).toEqual([q2.key])
  })
  it('bewaart als je de laatste versie zag, of als het antwoord gelijk is', async () => {
    expect((await put({ [q1.key]: '2026-12-01T10:00:00.123Z' }, { [q1.key]: 'Van mij' })).conflicts).toEqual([])
    expect((await put({}, { [q1.key]: 'Van collega' })).conflicts).toEqual([])
    expect(saved).toHaveLength(2)
  })
  it('meldt een leesfout in plaats van een lege kennisbank', async () => {
    db.error = { message: 'x' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { GET } = await import('@/app/api/kennisbank/route')
    expect((await GET(new Request('http://x/?clientId=c') as never)).status).toBe(500)
  })
})
