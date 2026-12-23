import { createClient, createAdminClient } from '@/lib/supabase/server'
import { isAdminUser } from '@/lib/auth-permissions'
import { parseClubCsv, planClubImport, type ExistingClub } from '@/lib/club-csv'
import { fetchAllRows } from '@/lib/planning-paginate'

async function requireAdmin() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  return user && isAdminUser(user) ? user : null
}

export async function POST(req: Request) {
  const user = await requireAdmin()
  if (!user) return new Response('Forbidden', { status: 403 })

  const { clientId, csv } = await req.json() as { clientId?: string; csv?: string }
  if (!clientId || !csv) return new Response('clientId en csv zijn verplicht', { status: 400 })

  const parsed = parseClubCsv(csv)
  if ('error' in parsed) return new Response(parsed.error, { status: 400 })

  const admin = createAdminClient()

  // Gepagineerd: boven de 1000 clubs zou de rest als nieuw gelden en dubbel
  // aangemaakt worden. Lukt het lezen niet, dan niets schrijven.
  let existing: ExistingClub[]
  try {
    existing = await fetchAllRows<ExistingClub>(() =>
      admin.from('club_lookup_clubs').select('id, full_name, sofascore_id').eq('client_id', clientId).order('id')
    )
  } catch (err) {
    console.error('Clubs lezen voor CSV-import mislukt:', err)
    return new Response('Kon de bestaande clubs niet lezen. Er is niets geïmporteerd.', { status: 500 })
  }

  const { inserts, updates, duplicates } = planClubImport(parsed.rows, existing)
  const now = new Date().toISOString()
  let inserted = 0, updated = 0, failed = 0

  for (const { id, values } of updates) {
    const { error } = await admin.from('club_lookup_clubs').update({ ...values, updated_at: now }).eq('id', id)
    if (error) { console.error('Club bijwerken mislukt:', error); failed++ } else updated++
  }
  for (const row of inserts) {
    const { error } = await admin.from('club_lookup_clubs').insert({
      competition: '', level: '', country: '', sofascore_id: '',
      ...row,
      client_id: clientId, needs_name: false, updated_at: now,
    })
    if (error) { console.error('Club toevoegen mislukt:', error); failed++ } else inserted++
  }

  // Competities die nog niet bestaan, worden aangemaakt.
  const countryByCompetition = new Map<string, string>()
  for (const { competition, country } of parsed.rows) {
    if (competition && !countryByCompetition.get(competition)) countryByCompetition.set(competition, country ?? '')
  }
  const { data: existingComps } = await admin
    .from('club_lookup_competitions')
    .select('name')
    .eq('client_id', clientId)
  const known = new Set((existingComps ?? []).map((c: { name: string }) => c.name.toLowerCase()))
  let competitionsAdded = 0
  for (const [name, country] of countryByCompetition) {
    if (known.has(name.toLowerCase())) continue
    known.add(name.toLowerCase())
    const { error } = await admin.from('club_lookup_competitions').insert({
      client_id: clientId, name, country, sofascore_tournament_id: '', sofascore_season_id: '',
    })
    if (error) { console.error('Competitie toevoegen mislukt:', error); failed++ } else competitionsAdded++
  }

  return Response.json({ inserted, updated, skipped: parsed.skipped + duplicates, failed, competitionsAdded })
}
