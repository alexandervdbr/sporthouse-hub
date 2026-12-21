import { describe, it, expect } from 'vitest'
import { isStaffEmail } from '@/lib/staff-domains'

describe('isStaffEmail', () => {
  it('herkent de domeinen van Sporthouse', () => {
    expect(isStaffEmail('jan@sporthousegroup.com')).toBe(true)
    expect(isStaffEmail(' Jan@Sporthouse.be ')).toBe(true)
  })

  it('niet een schooladres, privéadres of een lookalike', () => {
    expect(isStaffEmail('lien@student.school.be')).toBe(false)
    expect(isStaffEmail('lien@hotmail.com')).toBe(false)
    expect(isStaffEmail('x@sporthouse.be.evil.com')).toBe(false)
    expect(isStaffEmail('x@mail.sporthouse.be')).toBe(false)
    expect(isStaffEmail('geen-adres')).toBe(false)
  })
})
