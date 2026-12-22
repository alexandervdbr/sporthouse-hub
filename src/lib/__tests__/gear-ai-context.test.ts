import { describe, it, expect, vi } from 'vitest'
import type { GearBooking, GearCatalog } from '@/lib/gear/types'

vi.mock('@/lib/supabase/server', () => ({ createAdminClient: () => ({}) }))
import { formatGear } from '@/lib/gear/ai-context'

const item = (id: string, over = {}) => ({ id, category_id: 'cat', name: id, status: 'ok', status_note: null, responsible_client_id: null, responsible_user_id: null, responsible_name: null, contact_name: null, ...over })
const catalog = {
  categories: [{ id: 'cat', name: "Camera's", color: '', sort_order: 0 }, { id: 'leeg', name: 'Leeg', color: '', sort_order: 1 }],
  items: [item('A7'), item('Lens'), item('Drone', { status: 'defect', status_note: 'rotor' }), item('Oud', { status: 'uit_dienst' })],
  kits: [{ ...item('k'), name: 'Kit 1', responsible_client_id: 'cl', item_ids: ['Lens'] }],
  clients: [{ id: 'cl', name: 'Sporting Hasselt', color: null }],
} as unknown as GearCatalog
const booking = (start: string, end: string, over = {}) => ({ id: start, start_date: start, end_date: end, person_name: 'Jan', client: null, project: null, lines: [{ item_id: 'A7', via_kit_id: null, via_kit_name: null }], ...over }) as unknown as GearBooking

describe('formatGear', () => {
  const text = formatGear(catalog, [
    booking('2027-01-10', '2027-01-12', { client: { id: 'cl', name: 'Sporting Hasselt', color: null } }),
    booking('2027-01-04', '2027-01-04', { start_time: '09:00', end_time: '12:00' }),
  ])
  const line = (name: string) => text.split('\n').find(l => l.trim().startsWith(name)) ?? ''

  it('zet boekingen op datum, met wie en wanneer', () => {
    expect(line('A7')).toMatch(/bezet op 4 jan.*vanaf 09:00 tot 12:00.*door Jan; 10–12 jan.* door Jan voor Sporting Hasselt/)
  })
  it('noemt een vrij item vrij, met kit en verantwoordelijke', () => {
    expect(line('Lens')).toBe('  Lens [kit Kit 1]: volledig vrij. te bespreken met Sporting Hasselt')
  })
  it('noemt defect materiaal nooit vrij', () => {
    expect(line('Drone')).toContain('Defect (rotor). niet te boeken')
    expect(line('Drone')).not.toContain('vrij')
  })
  it('laat materiaal uit dienst en lege categorieën weg', () => {
    expect(text).not.toMatch(/Oud|Leeg/)
    expect(formatGear({ ...catalog, items: [] }, [])).toBe('(Geen materiaal zichtbaar.)')
  })
})
