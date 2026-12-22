import { describe, it, expect } from 'vitest'
import { addMonths } from '@/lib/date-step'

const step = (y: number, m: number, d: number, n: number) => {
  const r = addMonths(new Date(y, m - 1, d, 12), n)
  return [r.getFullYear(), r.getMonth() + 1, r.getDate()]
}

describe('addMonths', () => {
  it('slaat geen maand over op de 31e', () => {
    expect(step(2027, 1, 31, 1)).toEqual([2027, 2, 28])
    expect(step(2027, 3, 31, -1)).toEqual([2027, 2, 28])
    expect(step(2027, 5, 31, 1)).toEqual([2027, 6, 30])
  })
  it('gaat over de jaargrens', () => {
    expect(step(2026, 12, 15, 1)).toEqual([2027, 1, 15])
    expect(step(2027, 1, 15, -1)).toEqual([2026, 12, 15])
  })
  it('een jaar verder vanaf 29 februari blijft in februari', () => expect(step(2028, 2, 29, 12)).toEqual([2029, 2, 28]))
})
