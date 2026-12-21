// De e-maildomeinen van Sporthouse zelf. Wie zo'n adres heeft, logt in met
// Google; de codelogin op /login zegt dat meteen, zonder een code aan te
// vragen. Dat verraadt niets: het kijkt alleen naar het domein, niet naar
// wie een account heeft.
//
// Los bestand zonder server-imports: de loginpagina gebruikt het in de browser.
export const STAFF_EMAIL_DOMAINS = ['sporthousegroup.com', 'sporthouse.be'] as const

export function isStaffEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split('@')[1] ?? ''
  return (STAFF_EMAIL_DOMAINS as readonly string[]).includes(domain)
}
