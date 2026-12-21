import { after } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { trySendHubMail } from '@/lib/hub-mail'
import { loginCodeMail, mayUseLoginCode, verifyHookSignature } from '@/lib/login-code'

// Supabase's Send Email Hook: Supabase verstuurt zelf geen auth-mails meer,
// maar roept deze route aan met de gebruiker en de code. Hier valt de
// beslissing wie een inlogcode krijgt — zie src/lib/login-code.ts.
//
// Openbaar (geen sessie): de middleware laat deze route door, en de
// handtekening van Supabase is de enige toegang.
//
// Antwoordt altijd snel met 200 als het verzoek echt van Supabase komt, ook
// als er niets verstuurd wordt. Zo ziet wie een code aanvraagt geen verschil
// tussen een adres dat mag en een dat niet mag. De mail zelf gaat na het
// antwoord weg (after): Supabase wacht maar enkele seconden op een hook, en
// het Apps Script doet er soms langer over.

const HOOK_SECRET_ENV = 'SUPABASE_SEND_EMAIL_HOOK_SECRET'

interface HookPayload {
  user?: { id?: string }
  email_data?: { token?: string; email_action_type?: string }
}

export async function POST(req: Request) {
  const body = await req.text()
  const ok = verifyHookSignature(process.env[HOOK_SECRET_ENV], {
    id: req.headers.get('webhook-id'),
    timestamp: req.headers.get('webhook-timestamp'),
    signature: req.headers.get('webhook-signature'),
  }, body)
  if (!ok) {
    // Meestal: SUPABASE_SEND_EMAIL_HOOK_SECRET ontbreekt in deze omgeving,
    // of hoort bij een andere hook. Geen geheimen in de log.
    console.warn('Inlogcode: handtekening klopt niet', {
      secretSet: !!process.env[HOOK_SECRET_ENV],
      hasHeaders: !!req.headers.get('webhook-signature'),
    })
    return Response.json({ error: { http_code: 401, message: 'Ongeldige handtekening.' } }, { status: 401 })
  }

  let payload: HookPayload
  try {
    payload = JSON.parse(body)
  } catch {
    return Response.json({ error: { http_code: 400, message: 'Ongeldige inhoud.' } }, { status: 400 })
  }

  // Alleen de inlogcode voor een bestaand account ('magiclink' bij
  // signInWithOtp). Nieuwe accounts aanmaken staat uit, en wachtwoorden of
  // adreswijzigingen via mail gebruikt de hub niet — die mails gaan nergens
  // heen. Komt er ooit zo'n flow bij, dan hoort die hier zijn eigen mail.
  const action = payload.email_data?.email_action_type
  const token = payload.email_data?.token
  const userId = payload.user?.id
  if (action !== 'magiclink' || !token || !userId) {
    console.warn('Inlogcode: geen mail voor dit soort verzoek', { action, hasToken: !!token, hasUser: !!userId })
    return Response.json({})
  }

  after(async () => {
    // Het account vers ophalen in plaats van de kopie in de hook te geloven:
    // een recht of einddatum die net gewijzigd is, telt meteen.
    const { data, error } = await createAdminClient().auth.admin.getUserById(userId)
    if (error || !data.user) {
      console.error('Inlogcode: account niet gevonden', error?.message)
      return
    }
    if (!mayUseLoginCode(data.user)) {
      console.warn('Inlogcode: account mag niet met een code inloggen', { userId })
      return
    }
    const result = await trySendHubMail(data.user.email!, loginCodeMail(token))
    if (result.status !== 'verstuurd') console.error('Inlogcode niet verstuurd:', result.status, result.error)
    else console.log('Inlogcode verstuurd', { userId })
  })

  return Response.json({})
}
