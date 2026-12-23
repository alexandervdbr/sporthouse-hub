import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/planning-paginate'
import { BOOKING_SELECT, shapeBookings } from './booking-rows'
import { loadGearCatalog } from './catalog-server'
import { kitByItem } from './kits'
import { effectiveResponsible, responsibleBand } from './responsible'
import { isBookable, STATUS_LABEL } from './status'
import type { GearBooking, GearCatalog } from './types'
import { periodLabel } from './views'

// Het materiaal zoals de Expert AI het meekrijgt: per item vrij of bezet.

function bookingLabel(b: GearBooking, kitName: string | null): string {
  const times = [b.start_time && `vanaf ${b.start_time}`, b.end_time && `tot ${b.end_time}`].filter(Boolean).join(' ')
  const who = [b.person_name, b.client?.name].filter(Boolean).join(' voor ') || 'onbekend'
  return `${periodLabel(b.start_date, b.end_date)}${times ? ` (${times})` : ''} door ${who}`
    + `${b.project ? `, project ${b.project.name}` : ''}${kitName ? `, via kit ${kitName}` : ''}`
}

export function formatGear(catalog: GearCatalog, bookings: GearBooking[]): string {
  const items = catalog.items.filter(i => i.status !== 'uit_dienst')
  if (items.length === 0) return '(Geen materiaal zichtbaar.)'

  const kits = kitByItem(catalog.kits)
  const clients = new Map(catalog.clients.map(c => [c.id, c]))
  const booked = new Map<string, { start: string; label: string }[]>()
  for (const b of bookings) {
    for (const l of b.lines) {
      const list = booked.get(l.item_id) ?? []
      list.push({ start: `${b.start_date} ${b.start_time ?? ''}`, label: bookingLabel(b, l.via_kit_name) })
      booked.set(l.item_id, list)
    }
  }

  const lines: string[] = []
  for (const category of catalog.categories) {
    const inCategory = items.filter(i => i.category_id === category.id)
    if (inCategory.length === 0) continue
    lines.push(`**${category.name}**`)
    for (const item of inCategory) {
      const kit = kits.get(item.id) ?? null
      const responsible = effectiveResponsible(item, kit, clients)
      const taken = (booked.get(item.id) ?? []).sort((a, b) => a.start.localeCompare(b.start)).map(t => t.label)
      const facts = [
        item.status === 'ok' ? null : `${STATUS_LABEL[item.status]}${item.status_note ? ` (${item.status_note})` : ''}`,
        taken.length ? `bezet op ${taken.join('; ')}` : isBookable(item.status) ? 'volledig vrij' : 'niet te boeken',
        responsible ? `te bespreken met ${responsibleBand(responsible)}` : null,
      ].filter(Boolean)
      lines.push(`  ${item.name}${kit ? ` [kit ${kit.name}]` : ''}: ${facts.join('. ')}`)
    }
  }
  return lines.join('\n')
}

// Met de client van de gebruiker: wie de materiaalplanner niet mag zien, krijgt
// hier ook niets.
export async function gearContext(supabase: SupabaseClient, start: string, end: string): Promise<string> {
  try {
    const [catalog, rows] = await Promise.all([
      loadGearCatalog(supabase),
      fetchAllRows<unknown>(() => supabase
        .from('gear_bookings')
        .select(BOOKING_SELECT)
        .is('cancelled_at', null)
        .lte('start_date', end)
        .gte('end_date', start)
        .order('id')),
    ])
    return formatGear(catalog, await shapeBookings(rows))
  } catch (err) {
    console.error('Materiaal voor Expert AI laden mislukt:', err)
    return '(Het materiaal kon niet geladen worden.)'
  }
}
