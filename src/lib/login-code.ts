import { createHmac, timingSafeEqual } from 'crypto'
import { getSections } from '@/lib/auth-permissions'
import type { MailMessage } from '@/lib/poolwagens/mail'

// Inloggen met een eenmalige code per mail, voor wie geen Google-account
// heeft (stagiairs met een schooladres).
//
// Supabase maakt de code en stuurt ze niet zelf: met de Send Email Hook gaat
// elke auth-mail naar /api/auth/send-email. Daar valt de beslissing wie een
// code krijgt — en dus wie zo kan inloggen. De knop op de loginpagina
// verbergen zou niets beveiligen: iedereen kan Supabase rechtstreeks om een
// code vragen. Zonder mail geen code, dus de controle hier is de enige die
// telt.

/** Het recht in Beheer → Rollen (src/lib/access-roles.ts). */
export const LOGIN_CODE_SECTION = 'inloggen_met_code'

type CodeUser = {
  email?: string | null
  app_metadata?: { permissions?: { sections?: string[] }; expires_at?: string | null } & Record<string, unknown>
} | null | undefined

/**
 * Mag dit account inloggen met een code per mail?
 *
 * Niet via hasSection: daar mag een admin alles, en hier is het net andersom.
 * Wie Beheer heeft, logt altijd in met Google (en de tweestapsverificatie
 * daar), ook als het recht per ongeluk aan staat. Een verlopen account krijgt
 * ook geen code meer, al is de nachtelijke opruiming nog niet langs geweest.
 */
export function mayUseLoginCode(user: CodeUser, now: Date = new Date()): boolean {
  if (!user?.email) return false
  const sections = getSections(user)
  if (sections.includes('beheer')) return false
  if (!sections.includes('inloggen_met_code')) return false
  const expiresAt = user.app_metadata?.expires_at
  if (expiresAt && new Date(expiresAt) <= now) return false
  return true
}

// ── Het verzoek van Supabase controleren ────────────────────────────────────
//
// Supabase ondertekent de hook volgens Standard Webhooks: een HMAC-SHA256 van
// "<id>.<timestamp>.<body>" met het geheim uit het dashboard. Dat geheim ziet
// eruit als "v1,whsec_<base64>"; de sleutel is de base64 na "whsec_".

/** Hoe oud een verzoek mag zijn, tegen het opnieuw afspelen van een oud verzoek. */
const MAX_AGE_SECONDS = 5 * 60

export interface WebhookHeaders {
  id: string | null
  timestamp: string | null
  signature: string | null
}

function hookKey(secret: string): Buffer | null {
  const base64 = secret.trim().replace(/^v1,/, '').replace(/^whsec_/, '')
  if (!base64) return null
  const key = Buffer.from(base64, 'base64')
  return key.length >= 16 ? key : null
}

export function verifyHookSignature(
  secret: string | undefined,
  headers: WebhookHeaders,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): boolean {
  const key = secret ? hookKey(secret) : null
  const { id, timestamp, signature } = headers
  if (!key || !id || !timestamp || !signature) return false
  const ts = Number(timestamp)
  if (!Number.isInteger(ts) || Math.abs(nowSeconds - ts) > MAX_AGE_SECONDS) return false

  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest()
  // De header kan meerdere handtekeningen bevatten ("v1,abc v1,def"), bij het
  // wisselen van geheim. Eén die klopt volstaat.
  return signature.split(' ').some(part => {
    const [version, sig] = part.split(',')
    if (version !== 'v1' || !sig) return false
    const given = Buffer.from(sig, 'base64')
    return given.length === expected.length && timingSafeEqual(given, expected)
  })
}

// ── De mails ────────────────────────────────────────────────────────────────

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const NEVER_SHARE = 'Geef deze code nooit door, ook niet aan iemand van Sporthouse. Wij vragen er nooit naar.'

function layout(inner: string): string {
  return `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#18181b">${inner}</div>`
}

export function loginCodeMail(token: string): Omit<MailMessage, 'to'> {
  const code = token.replace(/\D/g, '')
  return {
    subject: `Je inlogcode voor Sporthouse Hub: ${code}`,
    text: [
      'Je inlogcode voor Sporthouse Hub:',
      '',
      code,
      '',
      'De code is 10 minuten geldig en werkt één keer.',
      NEVER_SHARE,
      '',
      'Heb je geen code aangevraagd? Dan mag je deze mail negeren.',
    ].join('\n'),
    html: layout(`
      <p style="margin:0 0 12px">Je inlogcode voor Sporthouse Hub:</p>
      <p style="margin:0 0 16px;font-size:32px;font-weight:700;letter-spacing:6px;font-family:ui-monospace,Menlo,monospace">${escapeHtml(code)}</p>
      <p style="margin:0 0 8px;font-size:14px;color:#52525b">De code is 10 minuten geldig en werkt één keer.</p>
      <p style="margin:0 0 16px;font-size:14px;color:#b91c1c"><strong>${escapeHtml(NEVER_SHARE)}</strong></p>
      <p style="margin:0;font-size:12px;color:#71717a">Heb je geen code aangevraagd? Dan mag je deze mail negeren.</p>`),
  }
}

export interface InviteMailInput {
  name: string
  email: string
  /** Link naar de loginpagina. */
  loginUrl: string
  /** Mag inloggen met een code (zie mayUseLoginCode). */
  viaCode: boolean
  /** Laatste dag van de toegang, als die er is (ISO-datum of -tijdstip). */
  expiresAt?: string | null
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString('nl-BE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Brussels' })
}

export function inviteMail(i: InviteMailInput): Omit<MailMessage, 'to'> {
  const first = i.name.trim().split(/\s+/)[0] || ''
  const hello = first ? `Hoi ${first},` : 'Hoi,'
  const until = i.expiresAt ? `Je account loopt tot ${formatDate(i.expiresAt)}.` : null
  const footer = 'Deze mail komt van een no-reply-adres. Met vragen kun je terecht bij je contactpersoon bij Sporthouse.'
  const noShare = 'Geef een inlogcode nooit door, ook niet aan iemand van Sporthouse.'

  // De stappen, als platte tekst en als HTML. {email} wordt vet in de HTML.
  const steps: [string, string][] = i.viaCode
    ? [
        ['Open Sporthouse Hub met de knop hieronder.', 'Open Sporthouse Hub met de knop hieronder.'],
        [`Kies "Log in met een code" en vul ${i.email} in.`, `Kies <strong>Log in met een code</strong> en vul <strong>${escapeHtml(i.email)}</strong> in.`],
        ['Je ontvangt een mail met een code van 6 cijfers. Vul die in om in te loggen.', 'Je ontvangt een mail met een code van 6 cijfers. Vul die in om in te loggen.'],
      ]
    : [
        ['Open Sporthouse Hub met de knop hieronder.', 'Open Sporthouse Hub met de knop hieronder.'],
        [`Kies "Inloggen met Google" en log in met ${i.email}.`, `Kies <strong>Inloggen met Google</strong> en log in met <strong>${escapeHtml(i.email)}</strong>.`],
      ]
  const googleToo = 'Is dit adres een Google-account? Dan kun je ook gewoon "Inloggen met Google" kiezen.'
  const googleTooHtml = 'Is dit adres een Google-account? Dan kun je ook gewoon <strong>Inloggen met Google</strong> kiezen.'

  return {
    subject: 'Je account op Sporthouse Hub',
    text: [
      hello,
      '',
      'Je hebt een account op Sporthouse Hub, het interne platform van Sporthouse.',
      '',
      'Zo log je in',
      ...steps.map(([t], n) => `${n + 1}. ${t}`),
      '',
      `Naar Sporthouse Hub: ${i.loginUrl}`,
      ...(i.viaCode ? ['', googleToo] : []),
      ...(until ? ['', until] : []),
      '',
      ...(i.viaCode ? [noShare] : []),
      footer,
    ].join('\n'),
    html: layout(`
      <p style="margin:0 0 12px">${escapeHtml(hello)}</p>
      <p style="margin:0 0 16px">Je hebt een account op Sporthouse Hub, het interne platform van Sporthouse.</p>
      <p style="margin:0 0 8px;font-weight:600">Zo log je in</p>
      <ol style="margin:0 0 16px;padding-left:20px">
        ${steps.map(([, h]) => `<li style="margin:0 0 4px">${h}</li>`).join('\n        ')}
      </ol>
      <p style="margin:0 0 16px"><a href="${escapeHtml(i.loginUrl)}" style="display:inline-block;padding:10px 18px;background:#3A913F;color:#fff;text-decoration:none;border-radius:8px;font-weight:600">Naar Sporthouse Hub</a></p>
      ${i.viaCode ? `<p style="margin:0 0 12px;font-size:14px;color:#52525b">${googleTooHtml}</p>` : ''}
      ${until ? `<p style="margin:0 0 16px;font-size:14px;color:#52525b">${escapeHtml(until)}</p>` : ''}
      ${i.viaCode ? `<p style="margin:0 0 4px;font-size:12px;color:#71717a">${escapeHtml(noShare)}</p>` : ''}
      <p style="margin:0;font-size:12px;color:#71717a">${escapeHtml(footer)}</p>`),
  }
}
