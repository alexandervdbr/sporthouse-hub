// Vercel weigert alles boven 4,5 MB nog vóór onze route draait, dus een hogere
// grens beloven heeft geen zin. Met wat marge voor de rest van het formulier.
export const MAX_PDF_BYTES = 4 * 1024 * 1024
export const MAX_PDF_LABEL = '4 MB'
export const PDF_TOO_BIG = `Bestand is te groot (max ${MAX_PDF_LABEL}).`

/** Uploadt een PDF. Geeft de foutmelding terug, of null als het lukte. */
export async function uploadPdf(url: string, file: File, clientId: string): Promise<string | null> {
  if (file.size > MAX_PDF_BYTES) return PDF_TOO_BIG
  const form = new FormData()
  form.append('file', file)
  form.append('clientId', clientId)
  try {
    const res = await fetch(url, { method: 'POST', body: form })
    if (res.ok) return null
    if (res.status === 413) return PDF_TOO_BIG
    // Een fout van Vercel zelf is tekst, geen JSON.
    const data = await res.json().catch(() => null)
    return data?.error ?? 'Uploaden mislukt. Probeer opnieuw.'
  } catch {
    return 'Geen verbinding. Probeer opnieuw.'
  }
}
