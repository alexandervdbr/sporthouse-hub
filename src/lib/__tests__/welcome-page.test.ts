import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_WELCOME, moveItem } from '@/lib/welcome-page'

// Een welcome_page-tabel met hoogstens één rij.
const state = vi.hoisted(() => ({
  sections: ['beheer'] as string[],
  row: null as null | { content: unknown; version: number },
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({
    data: { user: { email: 'ik@x.be', app_metadata: { permissions: { sections: state.sections } } } },
  }) } }),
  createAdminClient: () => ({ from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }),
    insert: (row: { content: unknown; version: number }) => ({ select: async () => {
      if (state.row) return { data: null, error: { code: '23505', message: 'duplicate' } }
      state.row = row
      return { data: [row], error: null }
    } }),
    update: (row: { content: unknown; version: number }) => ({ eq: () => ({ eq: (_: string, v: number) => ({ select: async () => {
      if (state.row?.version !== v) return { data: [], error: null }
      state.row = row
      return { data: [row], error: null }
    } }) }) }),
  }) }),
}))

import { PUT } from '@/app/api/welcome/route'
import { loadWelcome, welcomeSchema } from '@/lib/welcome-page-server'
import WelcomeView from '@/components/welcome/WelcomeView'

const put = (content: unknown, version: number) =>
  PUT(new Request('http://x/', { method: 'PUT', body: JSON.stringify({ content, version }) }))

beforeEach(() => { state.sections = ['beheer']; state.row = null })

describe('welkompagina', () => {
  it('heeft een geldige standaardtekst en toont die zolang niets bewaard is', async () => {
    expect(welcomeSchema.parse(DEFAULT_WELCOME)).toEqual(DEFAULT_WELCOME)
    expect(await loadWelcome()).toEqual({ content: DEFAULT_WELCOME, version: 0 })
  })

  it('laat alleen admins bewaren', async () => {
    state.sections = ['welkom_stagiair']
    expect((await put(DEFAULT_WELCOME, 0)).status).toBe(403)
    expect(state.row).toBeNull()
  })

  it('bewaart en telt de versie op', async () => {
    expect((await put({ ...DEFAULT_WELCOME, title: 'Hallo' }, 0)).status).toBe(200)
    expect((await put({ ...DEFAULT_WELCOME, title: 'Dag' }, 1)).status).toBe(200)
    expect(await loadWelcome()).toMatchObject({ content: { title: 'Dag' }, version: 2 })
  })

  it('overschrijft het werk van een collega niet', async () => {
    state.row = { content: DEFAULT_WELCOME, version: 3 }
    expect((await put(DEFAULT_WELCOME, 0)).status).toBe(409)
    expect((await put(DEFAULT_WELCOME, 2)).status).toBe(409)
    expect(state.row.version).toBe(3)
  })

  it('weigert ongeldige inhoud', async () => {
    expect((await put({ ...DEFAULT_WELCOME, title: ' ' }, 0)).status).toBe(400)
    expect((await put({ ...DEFAULT_WELCOME, blocks: [{ type: 'html' }] }, 0)).status).toBe(400)
  })

  it('verschuift alleen binnen de lijst', () => {
    expect(moveItem([1, 2, 3], 0, 1)).toEqual([2, 1, 3])
    expect(moveItem([1, 2, 3], 0, -1)).toEqual([1, 2, 3])
  })

  it('toont opmaak, maar geen html of gevaarlijke links', () => {
    const html = renderToStaticMarkup(createElement(WelcomeView, {
      clients: [],
      content: { ...DEFAULT_WELCOME, blocks: [], closing: '**vet** <script>x</script> [a](javascript:alert(1)) [b](https://x.be)' },
    }))
    expect(html).toContain('vet</strong>')
    expect(html).toContain('href="https://x.be"')
    expect(html).not.toContain('<script')
    expect(html).not.toContain('javascript:')
  })
})
