import { describe, it, expect } from 'vitest'
import { parseClubCsv, planClubImport } from '@/lib/club-csv'

const rows = (csv: string) => {
  const r = parseClubCsv(csv)
  if ('error' in r) throw new Error(r.error)
  return r.rows
}

describe('parseClubCsv', () => {
  it.each([[','], [';'], ['\t']])('leest scheidingsteken %j', (d) => {
    expect(rows(`full_name${d}short_name${d}country\nAC Milan${d}Milan${d}IT`)).toEqual([{ full_name: 'AC Milan', short_name: 'Milan', country: 'IT' }])
  })
  it('leest BOM, hoofdletters en aanhalingstekens', () => {
    expect(rows('\uFEFFFull_Name,Short_Name\r\n"Club, FC","De ""Club"""\r\n')).toEqual([{ full_name: 'Club, FC', short_name: 'De "Club"' }])
  })
  it('laat lege cellen weg en slaat rijen zonder naam over', () => {
    expect(parseClubCsv('full_name,short_name,level\nA,a,\n,b,1')).toEqual({ rows: [{ full_name: 'A', short_name: 'a' }], skipped: 1 })
  })
  it('meldt ontbrekende verplichte kolommen', () => {
    expect(parseClubCsv('naam,kort\nA,a')).toHaveProperty('error')
  })
})

describe('planClubImport', () => {
  const existing = [{ id: '1', full_name: 'AC Milan', sofascore_id: '2692' }, { id: '2', full_name: 'Genoa', sofascore_id: '' }]

  it('werkt alleen bij wat in het bestand staat, en nooit de interne naam', () => {
    const plan = planClubImport([{ full_name: 'ac milan', short_name: 'X', country: 'IT' }], existing)
    expect(plan).toEqual({ inserts: [], updates: [{ id: '1', values: { full_name: 'ac milan', country: 'IT' } }], duplicates: 0 })
  })
  it('herkent een hernoemde club aan het sofascore-id', () => {
    expect(planClubImport([{ full_name: 'Milan AC', short_name: 'M', sofascore_id: '2692' }], existing).updates[0].id).toBe('1')
  })
  it('voegt dezelfde club maar één keer toe', () => {
    const plan = planClubImport([
      { full_name: 'Como', short_name: 'Como', sofascore_id: '9' },
      { full_name: 'como', short_name: 'Como' },
      { full_name: 'Como 1907', short_name: 'Como', sofascore_id: '9' },
    ], existing)
    expect(plan.inserts).toHaveLength(1)
    expect(plan.duplicates).toBe(2)
  })
})
