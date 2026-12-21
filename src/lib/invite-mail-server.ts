import type { User } from '@supabase/supabase-js'
import { trySendHubMail } from '@/lib/hub-mail'
import { inviteMail, mayUseLoginCode } from '@/lib/login-code'
import type { MailStatus } from '@/lib/poolwagens/types'

// De welkomstmail bij een uitnodiging (Beheer → Gebruikers), via het eigen
// Apps Script van de hub (src/lib/hub-mail.ts). Of er uitleg over de inlogcode in staat,
// hangt af van het account zelf (mayUseLoginCode), niet van wat het scherm
// dacht.
//
// origin: het adres waarop de beheerder zat. Zo landt een uitnodiging die
// vanuit een preview verstuurd is ook op die preview.
export async function sendInviteMail(user: User, origin: string): Promise<{ status: MailStatus; error: string | null }> {
  if (!user.email) return { status: 'geen_ontvangers', error: null }
  const name = (user.user_metadata?.full_name ?? user.user_metadata?.name ?? '') as string
  return trySendHubMail(user.email, inviteMail({
    name,
    email: user.email,
    loginUrl: `${origin.replace(/\/$/, '')}/login`,
    viaCode: mayUseLoginCode(user),
    expiresAt: (user.app_metadata?.expires_at as string | undefined) ?? null,
  }))
}
