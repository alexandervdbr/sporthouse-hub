import { requireGear, dbErrorResponse } from '@/lib/gear/server'
import { loadGearCatalog } from '@/lib/gear/catalog-server'

export async function GET() {
  const auth = await requireGear('view')
  if ('error' in auth) return auth.error
  try {
    return Response.json(await loadGearCatalog(auth.supabase))
  } catch (err) {
    return dbErrorResponse(err as Parameters<typeof dbErrorResponse>[0])
  }
}
