import { describe, it, expect } from 'vitest'
import { createHmac } from 'crypto'
import { hubMailConfig } from '@/lib/hub-mail'
import { inviteMail, loginCodeMail, mayUseLoginCode, verifyHookSignature } from '@/lib/login-code'

const NOW = new Date('2027-01-15T10:00:00Z')
const user = (sections: string[], extra: Record<string, unknown> = {}) =>
  ({ email: 'stagiair@school.be', app_metadata: { permissions: { sections }, ...extra } })

describe('mayUseLoginCode', () => {
  it('een stagiair met het recht krijgt een code', () => {
    expect(mayUseLoginCode(user(['dashboard', 'inloggen_met_code']), NOW)).toBe(true)
  })

  it('een collega zonder het recht niet', () => {
    expect(mayUseLoginCode(user(['dashboard', 'planning']), NOW)).toBe(false)
    expect(mayUseLoginCode({ email: 'nieuw@x.be', app_metadata: {} }, NOW)).toBe(false)
  })

  it('wie Beheer heeft nooit, ook niet met het recht aan', () => {
    expect(mayUseLoginCode(user(['beheer']), NOW)).toBe(false)
    expect(mayUseLoginCode(user(['beheer', 'inloggen_met_code']), NOW)).toBe(false)
  })

  it('een verlopen account niet', () => {
    expect(mayUseLoginCode(user(['inloggen_met_code'], { expires_at: '2027-01-15T09:59:59Z' }), NOW)).toBe(false)
    expect(mayUseLoginCode(user(['inloggen_met_code'], { expires_at: '2027-02-01T00:00:00Z' }), NOW)).toBe(true)
  })

  it('zonder account of e-mail niet', () => {
    expect(mayUseLoginCode(null, NOW)).toBe(false)
    expect(mayUseLoginCode({ email: null, app_metadata: { permissions: { sections: ['inloggen_met_code'] } } }, NOW)).toBe(false)
  })
})

describe('verifyHookSignature', () => {
  const keyBase64 = Buffer.from('een-geheim-van-voldoende-lengte!').toString('base64')
  const SECRET = `v1,whsec_${keyBase64}`
  const body = JSON.stringify({ user: { id: 'u1' }, email_data: { token: '123456', email_action_type: 'magiclink' } })
  const ts = 1_800_000_000
  const sign = (b: string, t = ts, id = 'msg_1') =>
    'v1,' + createHmac('sha256', Buffer.from(keyBase64, 'base64')).update(`${id}.${t}.${b}`).digest('base64')

  it('aanvaardt een juiste handtekening', () => {
    expect(verifyHookSignature(SECRET, { id: 'msg_1', timestamp: String(ts), signature: sign(body) }, body, ts)).toBe(true)
  })

  it('aanvaardt er één van meerdere (bij het wisselen van geheim)', () => {
    const sig = `v1,ZmFrZQ== ${sign(body)}`
    expect(verifyHookSignature(SECRET, { id: 'msg_1', timestamp: String(ts), signature: sig }, body, ts)).toBe(true)
  })

  it('weigert een verkeerd geheim of een gewijzigde inhoud', () => {
    const other = `v1,whsec_${Buffer.from('een-ander-geheim-van-lengte-ook!').toString('base64')}`
    expect(verifyHookSignature(other, { id: 'msg_1', timestamp: String(ts), signature: sign(body) }, body, ts)).toBe(false)
    expect(verifyHookSignature(SECRET, { id: 'msg_1', timestamp: String(ts), signature: sign(body) }, body.replace('u1', 'u2'), ts)).toBe(false)
  })

  it('weigert een oud verzoek', () => {
    expect(verifyHookSignature(SECRET, { id: 'msg_1', timestamp: String(ts), signature: sign(body) }, body, ts + 10 * 60)).toBe(false)
  })

  it('weigert zonder geheim of zonder headers', () => {
    expect(verifyHookSignature(undefined, { id: 'msg_1', timestamp: String(ts), signature: sign(body) }, body, ts)).toBe(false)
    expect(verifyHookSignature(SECRET, { id: null, timestamp: String(ts), signature: sign(body) }, body, ts)).toBe(false)
    expect(verifyHookSignature(SECRET, { id: 'msg_1', timestamp: String(ts), signature: null }, body, ts)).toBe(false)
  })
})

describe('hubMailConfig', () => {
  it('leest de eigen variabelen, niet die van de poolwagens', () => {
    const url = 'https://script.google.com/macros/s/abc123/exec'
    const secret = 'x'.repeat(32)
    expect(hubMailConfig({ HUB_MAIL_WORKER_URL: url, HUB_MAIL_WORKER_SECRET: secret })).toEqual({ url, secret })
    expect(hubMailConfig({ POOLWAGENS_MAIL_WORKER_URL: url, POOLWAGENS_MAIL_WORKER_SECRET: secret })).toBeNull()
  })
})

describe('de mails', () => {
  it('de codemail toont de code en waarschuwt', () => {
    const m = loginCodeMail('123456')
    expect(m.subject).toContain('123456')
    expect(m.text).toContain('Geef deze code nooit door')
  })

  it('de uitnodiging voor een stagiair geeft de stappen met de code en noemt de einddatum', () => {
    const m = inviteMail({ name: 'Lien Peeters', email: 'lien@school.be', loginUrl: 'https://hub.example/login', viaCode: true, expiresAt: '2027-06-30' })
    expect(m.subject).toBe('Je account op Sporthouse Hub')
    expect(m.text).toContain('Hoi Lien,')
    expect(m.text).toContain('2. Kies "Log in met een code" en vul lien@school.be in.')
    expect(m.text).toContain('3. Je ontvangt een mail met een code van 6 cijfers. Vul die in om in te loggen.')
    expect(m.text).toContain('Je account loopt tot 30 juni 2027.')
    expect(m.text).toContain('https://hub.example/login')
    expect(m.text).toContain('nooit door')
    expect(m.html).toContain('<ol')
  })

  it('de uitnodiging voor een collega noemt alleen Google', () => {
    const m = inviteMail({ name: '', email: 'jan@sporthouse.be', loginUrl: 'https://hub.example/login', viaCode: false })
    expect(m.text).toContain('Hoi,')
    expect(m.text).toContain('2. Kies "Inloggen met Google" en log in met jan@sporthouse.be.')
    expect(m.text).not.toContain('code')
    expect(m.text).toContain('no-reply')
  })

  it('ontsnapt HTML in de naam', () => {
    const m = inviteMail({ name: '<b>x</b>', email: 'a@b.be', loginUrl: 'https://hub.example/login', viaCode: false })
    expect(m.html).not.toContain('<b>x</b>')
  })
})
