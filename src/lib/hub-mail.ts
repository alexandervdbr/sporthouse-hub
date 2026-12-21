import { mailConfig, trySendMail, type MailConfig, type MailMessage } from '@/lib/poolwagens/mail'
import type { MailStatus } from '@/lib/poolwagens/types'

// Mails van de hub zelf (inlogcodes, uitnodigingen) via een eigen Apps
// Script: apps-script/hub-mail/Code.gs. Zelfde werking als de poolwagenmails,
// maar een apart script met een eigen geheim, dat altijd als "Sporthouse Hub"
// vanaf no-reply verstuurt. Zo blijft het poolwagenscript onaangeroerd en kan
// dit script later los naar een algemeen account verhuizen.

export function hubMailConfig(env: Record<string, string | undefined> = process.env): MailConfig | null {
  // Dezelfde controles op URL en geheim als bij de poolwagens.
  return mailConfig({
    POOLWAGENS_MAIL_WORKER_URL: env.HUB_MAIL_WORKER_URL,
    POOLWAGENS_MAIL_WORKER_SECRET: env.HUB_MAIL_WORKER_SECRET,
  })
}

export function trySendHubMail(to: string, msg: Omit<MailMessage, 'to'>): Promise<{ status: MailStatus; error: string | null }> {
  return trySendMail([to], msg, hubMailConfig())
}
