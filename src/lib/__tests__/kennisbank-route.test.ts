import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ALL_QUESTIONS } from '@/lib/kennisbank-questions'

const saved: Record<string, unknown>[][] = []
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user: { email: 'ik@x.be', app_metadata: { permissions: { sections: ['beheer'] } } } } }) } }),
  createAdminClient: () => ({ from: () => ({ upsert: async (rows: Record<string, unknown>[]) => { saved.push(rows); return { error: null } } }) }),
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
