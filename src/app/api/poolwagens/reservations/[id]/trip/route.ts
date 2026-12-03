import { requirePoolwagens, dbErrorResponse, readJson } from '@/lib/poolwagens/server'
import { parseTripCorrectionInput } from '@/lib/poolwagens/reservation-input'

// PATCH — een teruggebrachte rit verbeteren: vertrek, aankomst, beide
// kilometerstanden, klant en notitie. Iedereen met Gebruiken, ook voor de rit
// van een ander. Een verbeterde aankomst-km schuift door naar de volgende rit
// en de stand van de wagen; dat en de overige regels beslist de database
// (pool_correct_trip, 0102).
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePoolwagens('use')
  if ('error' in auth) return auth.error
  const { supabase } = auth
  const { id } = await params

  const parsed = parseTripCorrectionInput(await readJson(req))
  if ('error' in parsed) return new Response(parsed.error, { status: 400 })

  const { error } = await supabase.rpc('pool_correct_trip', { p_id: id, ...parsed.args })
  if (error) return dbErrorResponse(error)
  return new Response(null, { status: 204 })
}
