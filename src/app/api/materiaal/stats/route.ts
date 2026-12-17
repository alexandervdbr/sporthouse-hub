import { requireGear, dbErrorResponse } from '@/lib/gear/server'
import { isISODate } from '@/lib/gear/dates'

// GET ?start=&end=&category=&items=&kit= — de statistieken van de planner,
// geteld in de database (gear_stats, 0104). Eén klein antwoord per keer dat
// iemand de pagina of een filter verandert; niets op een timer.
//
//   start     leeg = vanaf de eerste boeking
//   end       leeg = vandaag
//   category  alleen die categorie
//   items     komma-lijst van item-id's (zijpaneel van een item of model)
//   kit       alleen wat via die kit geboekt werd (zijpaneel van een kit)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: Request) {
  const auth = await requireGear('stats')
  if ('error' in auth) return auth.error
  const { supabase } = auth

  const url = new URL(req.url)
  const start = url.searchParams.get('start') || null
  const end = url.searchParams.get('end') || null
  const category = url.searchParams.get('category') || null
  const kit = url.searchParams.get('kit') || null
  const items = url.searchParams.get('items')?.split(',').filter(Boolean) ?? null

  if ((start && !isISODate(start)) || (end && !isISODate(end))) return new Response('Ongeldige datum', { status: 400 })
  if (start && end && end < start) return new Response('Het begin ligt na het einde.', { status: 400 })
  if ((category && !UUID_RE.test(category)) || (kit && !UUID_RE.test(kit)) || items?.some(id => !UUID_RE.test(id))) {
    return new Response('Ongeldige filter', { status: 400 })
  }
  if (items && items.length > 200) return new Response('Te veel items', { status: 400 })

  const { data, error } = await supabase.rpc('gear_stats', {
    p_start: start, p_end: end, p_category_id: category, p_item_ids: items?.length ? items : null, p_kit_id: kit,
  })
  if (error) return dbErrorResponse(error)
  return Response.json(data, { headers: { 'Cache-Control': 'private, no-store' } })
}
