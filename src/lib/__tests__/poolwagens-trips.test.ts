import { describe, it, expect } from 'vitest'
import { canCancelReservation, endangeredReservations, hasStarted, isOpenTrip, previousOpenTrip, restartsLater, tripState } from '@/lib/poolwagens/trips'

const NOW = new Date('2026-11-04T12:00:00Z')
const h = (hours: number) => new Date(NOW.getTime() + hours * 3600_000).toISOString()

const res = (id: string, car: string, start: number, end: number, extra: Partial<{ departed_at: string | null; arrived_at: string | null }> = {}) => ({
  id, car_id: car, start_at: h(start), end_at: h(end), departed_at: null as string | null, arrived_at: null as string | null, ...extra,
})

describe('tripState', () => {
  it('gepland, onderweg, te laat, teruggebracht', () => {
    expect(tripState(res('a', 'c', 1, 2), NOW)).toBe('gepland')
    expect(tripState(res('a', 'c', -1, 2, { departed_at: h(-1) }), NOW)).toBe('onderweg')
    expect(tripState(res('a', 'c', -3, -1, { departed_at: h(-3) }), NOW)).toBe('te_laat')
    expect(tripState(res('a', 'c', -3, -1, { departed_at: h(-3), arrived_at: h(-0.5) }), NOW)).toBe('teruggebracht')
    expect(isOpenTrip(res('a', 'c', -3, -1, { departed_at: h(-3) }), NOW)).toBe(true)
  })
})

describe('endangeredReservations (te laat terug)', () => {
  it('de eerstvolgende reservatie binnen 24 uur op dezelfde wagen', () => {
    const list = [
      res('late', 'c1', -5, -1, { departed_at: h(-5) }),
      res('next', 'c1', 2, 4),
      res('later', 'c1', 6, 8),
      res('other-car', 'c2', 1, 2),
    ]
    expect([...endangeredReservations(list, NOW)]).toEqual([['next', 'late']])
  })

  it('niets als de volgende verder dan 24 uur ligt', () => {
    expect(endangeredReservations([res('late', 'c1', -5, -1, { departed_at: h(-5) }), res('next', 'c1', 30, 32)], NOW).size).toBe(0)
  })

  it('niets als de rit niet te laat is of al terug', () => {
    expect(endangeredReservations([res('ok', 'c1', -1, 1, { departed_at: h(-1) }), res('next', 'c1', 2, 3)], NOW).size).toBe(0)
    expect(endangeredReservations([res('back', 'c1', -5, -1, { departed_at: h(-5), arrived_at: h(-0.5) }), res('next', 'c1', 2, 3)], NOW).size).toBe(0)
  })

  it('een reservatie die al begon maar niet kon vertrekken, komt ook in het gedrang', () => {
    const list = [res('late', 'c1', -5, -2, { departed_at: h(-5) }), res('next', 'c1', -1, 3)]
    expect(endangeredReservations(list, NOW).get('next')).toBe('late')
  })
})

describe('previousOpenTrip (vorige rit afsluiten)', () => {
  const late = res('late', 'c1', -5, -2, { departed_at: h(-5) })
  const mine = res('mine', 'c1', -1, 3)
  it('de te late rit die een begonnen reservatie tegenhoudt', () => {
    expect(previousOpenTrip(mine, [late, mine], NOW)?.id).toBe('late')
    const ended = res('ended', 'c1', -1.5, -0.5)
    expect(previousOpenTrip(ended, [late, ended], NOW)?.id).toBe('late')
  })
  it('niet vóór het uur, niet voor een gestarte rit, niet bij een andere wagen of een rit die terug of nog op tijd is', () => {
    const future = res('f', 'c1', 1, 3)
    expect(previousOpenTrip(future, [late, future], NOW)).toBeNull()
    const gone = { ...mine, departed_at: h(-1) }
    expect(previousOpenTrip(gone, [late, gone], NOW)).toBeNull()
    expect(previousOpenTrip({ ...mine, arrived_at: h(0) }, [late], NOW)).toBeNull()
    expect(previousOpenTrip(mine, [{ ...late, car_id: 'c2' }], NOW)).toBeNull()
    expect(previousOpenTrip(mine, [{ ...late, arrived_at: h(-2) }], NOW)).toBeNull()
    expect(previousOpenTrip(mine, [{ ...late, end_at: h(1) }], NOW)).toBeNull()
  })
})

describe('rechten op een reservatie (zoals de database)', () => {
  it('vertrek van een lopende rit naar later: weer een reservatie (0099)', () => {
    const trip = { start_at: h(-1), departed_at: h(-1), arrived_at: null }
    expect(restartsLater(trip, h(1), NOW)).toBe(true)
    expect(restartsLater(trip, h(-0.5), NOW)).toBe(false) // verschoven, maar al voorbij: blijft onderweg
    expect(restartsLater(trip, h(-1), NOW)).toBe(false) // niet verschoven
    expect(restartsLater({ ...trip, departed_at: null }, h(1), NOW)).toBe(false) // nog geen rit
    expect(restartsLater({ ...trip, arrived_at: h(-0.2) }, h(1), NOW)).toBe(false) // al terug
    expect(restartsLater(trip, null, NOW)).toBe(false)
  })
  it('annuleren: iedereen, ook een begonnen rit (niet gereden), niet na aankomst (0102)', () => {
    expect(canCancelReservation({ arrived_at: null })).toBe(true)
    expect(canCancelReservation({ arrived_at: h(-1) })).toBe(false)
  })
  it('begonnen: vertrokken, of het gereserveerde uur is voorbij', () => {
    expect(hasStarted({ departed_at: null, start_at: h(1) }, NOW)).toBe(false)
    expect(hasStarted({ departed_at: null, start_at: h(-1) }, NOW)).toBe(true)
    expect(hasStarted({ departed_at: h(-1), start_at: h(-1) }, NOW)).toBe(true)
  })
})
