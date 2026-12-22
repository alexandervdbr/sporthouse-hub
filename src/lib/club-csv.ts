import Papa from 'papaparse'

// CSV-import van de Club Lookup, los van de route zodat ze te testen is.

const OPTIONAL = ['competition', 'level', 'country', 'sofascore_id'] as const
type Optional = (typeof OPTIONAL)[number]

export type ClubCsvRow = { full_name: string; short_name: string } & Partial<Record<Optional, string>>
export interface ExistingClub { id: string; full_name: string; sofascore_id: string | null }

// Excel bewaart in het Nederlands met puntkomma's, vandaar de keuze uit
// meerdere scheidingstekens. Lege cellen en ontbrekende kolommen komen niet in
// de rij terecht: anders wist de import die gegevens bij bestaande clubs.
export function parseClubCsv(csv: string): { rows: ClubCsvRow[]; skipped: number } | { error: string } {
  const parsed = Papa.parse<Record<string, string>>(csv.replace(/^\uFEFF/, '').trim(), {
    header: true,
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', ';', '\t'],
    transformHeader: h => h.trim().toLowerCase(),
  })
  const fields = parsed.meta.fields ?? []
  if (!fields.includes('full_name') || !fields.includes('short_name')) {
    return { error: 'Kolommen "full_name" en "short_name" zijn verplicht' }
  }
  if (parsed.data.length === 0) return { error: 'Leeg CSV bestand' }

  const rows: ClubCsvRow[] = []
  let skipped = 0
  for (const raw of parsed.data) {
    const full_name = raw.full_name?.trim()
    const short_name = raw.short_name?.trim()
    if (!full_name || !short_name) { skipped++; continue }
    const row: ClubCsvRow = { full_name, short_name }
    for (const key of OPTIONAL) {
      const value = raw[key]?.trim()
      if (value) row[key] = value
    }
    rows.push(row)
  }
  return { rows, skipped }
}

// Verdeelt de rijen over nieuw en bestaand. Een club herkennen we aan het
// sofascore-id, anders aan de naam. Staat een club twee keer in het bestand,
// dan telt de eerste rij.
export function planClubImport(rows: ClubCsvRow[], existing: ExistingClub[]) {
  const byName = new Map(existing.map(c => [c.full_name.toLowerCase(), c]))
  const bySofa = new Map(existing.filter(c => c.sofascore_id).map(c => [c.sofascore_id as string, c]))
  const seen = new Set<string>()
  const inserts: ClubCsvRow[] = []
  // De interne naam (short_name) van een bestaande club blijft altijd staan.
  const updates: { id: string; values: Omit<ClubCsvRow, 'short_name'> }[] = []
  let duplicates = 0

  for (const row of rows) {
    const match = (row.sofascore_id && bySofa.get(row.sofascore_id)) || byName.get(row.full_name.toLowerCase())
    const keys = match
      ? [`id:${match.id}`]
      : [`naam:${row.full_name.toLowerCase()}`, ...(row.sofascore_id ? [`sofa:${row.sofascore_id}`] : [])]
    if (keys.some(k => seen.has(k))) { duplicates++; continue }
    keys.forEach(k => seen.add(k))

    if (match) {
      const { short_name: _short, ...values } = row
      void _short
      updates.push({ id: match.id, values })
    } else {
      inserts.push(row)
    }
  }
  return { inserts, updates, duplicates }
}
