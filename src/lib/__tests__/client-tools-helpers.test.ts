import { describe, it, expect, vi, afterEach } from 'vitest'
import { parseOptions } from '@/lib/copy-options'
import { MAX_PDF_BYTES, PDF_TOO_BIG, uploadPdf } from '@/lib/pdf-upload'
import { statsRange } from '@/lib/planner-stats'
import { parseSnippets } from '@/lib/snippets'

describe('parseOptions', () => {
  it('leest tien opties, ook 10', () => {
    const text = Array.from({ length: 10 }, (_, i) => `${i + 1}. Tekst ${i + 1}`).join('\n\n')
    expect(parseOptions(text)).toEqual(Array.from({ length: 10 }, (_, i) => `Tekst ${i + 1}`))
  })
  it('telt de inleiding niet mee en houdt opties van meer regels samen', () => {
    expect(parseOptions('Hier zijn ze:\n\n1.\n**TITEL:** A\n**CAPTION:** B\n\n---\n\n2. C')).toEqual(['**TITEL:** A\n**CAPTION:** B', 'C'])
  })
  it('leest vette nummers', () => {
    expect(parseOptions('**1.** A\n**2. B**')).toEqual(['A', '**B**'])
  })
  it('splitst niet op een los getal', () => {
    expect(parseOptions('1. In\n2026. Wat een jaar\n2. Uit')).toEqual(['In\n2026. Wat een jaar', 'Uit'])
    expect(parseOptions('Gewoon een antwoord.')).toEqual(['Gewoon een antwoord.'])
  })
})

describe('statsRange', () => {
  const now = new Date(2026, 11, 22, 12)
  it.each([
    ['1m', '2026-12-01', '2026-12-31'],
    ['prev', '2026-11-01', '2026-11-30'],
    ['3m', '2026-10-01', '2026-12-31'],
    ['1y', '2026-01-01', '2026-12-31'],
  ])('%s', (period, from, to) => expect(statsRange(period, now)).toEqual({ from, to }))
  it('vorige maand in januari is december', () => {
    expect(statsRange('prev', new Date(2027, 0, 31))).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })
})

describe('parseSnippets', () => {
  const full = '{"quote":"A","reden":"r","platform":["TikTok"],"toon":"grappig"}'
  it('leest JSON, ook in een codeblok', () => {
    expect(parseSnippets('```json\n[' + full + ']\n```')).toEqual([{ quote: 'A', reden: 'r', platform: ['TikTok'], toon: 'grappig' }])
  })
  it('houdt de volledige snippets van een afgekapt antwoord', () => {
    expect(parseSnippets(`[${full}, {"quote":"B","reden":"half`)).toHaveLength(1)
  })
  it('vult ontbrekende velden aan en laat rijen zonder quote weg', () => {
    expect(parseSnippets('[{"quote":"A","platform":"TikTok"},{"reden":"x"},null]')).toEqual([{ quote: 'A', reden: '', platform: ['TikTok'], toon: '' }])
  })
  it('geeft niets bij onzin', () => expect(parseSnippets('Sorry, dat lukt niet.')).toEqual([]))
})

describe('uploadPdf', () => {
  afterEach(() => vi.unstubAllGlobals())
  const file = (size = 1) => new File([new Uint8Array(size)], 'a.pdf', { type: 'application/pdf' })
  const answer = (res: Response) => vi.stubGlobal('fetch', vi.fn(async () => res))

  it('weigert te grote bestanden zonder te uploaden', async () => {
    answer(new Response('{}'))
    expect(await uploadPdf('/x', file(MAX_PDF_BYTES + 1), 'c')).toBe(PDF_TOO_BIG)
    expect(fetch).not.toHaveBeenCalled()
  })
  it('vertaalt de antwoorden', async () => {
    answer(new Response('{}')); expect(await uploadPdf('/x', file(), 'c')).toBeNull()
    answer(new Response('Request Entity Too Large', { status: 413 })); expect(await uploadPdf('/x', file(), 'c')).toBe(PDF_TOO_BIG)
    answer(new Response('{"error":"Gescand"}', { status: 400 })); expect(await uploadPdf('/x', file(), 'c')).toBe('Gescand')
    answer(new Response('<html>', { status: 502 })); expect(await uploadPdf('/x', file(), 'c')).toMatch(/mislukt/)
    vi.stubGlobal('fetch', async () => { throw new TypeError() }); expect(await uploadPdf('/x', file(), 'c')).toMatch(/verbinding/)
  })
})
