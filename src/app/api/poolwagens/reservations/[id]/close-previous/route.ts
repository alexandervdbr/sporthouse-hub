import { requirePoolwagens, dbErrorResponse, readJson } from '@/lib/poolwagens/server'
import { parseClosePreviousInput } from '@/lib/poolwagens/reservation-input'

// POST — de vorige rit met deze wagen afsluiten (vergeten aankomst), door wie
// de volgende reservatie heeft. Alleen als de wagen effectief terug is; wie
// mag en wanneer, beslist de database (pool_close_previous_trip, 0100).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePoolwagens('use')
  if ('error' in auth) return auth.error
  const { supabase } = auth
  const { id } = await params

  const parsed = parseClosePreviousInput(await readJson(req))
  if ('error' in parsed) return new Response(parsed.error, { status: 400 })

  const { error } = await supabase.rpc('pool_close_previous_trip', { p_id: id, ...parsed.args })
  if (error) return dbErrorResponse(error)
  return new Response(null, { status: 204 })
}
