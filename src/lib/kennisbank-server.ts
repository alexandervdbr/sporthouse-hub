// De kennisbank van een klant voor de AI-tools. Gooit een fout als het lezen
// mislukt.
//
// Via de admin-client: client_knowledge heeft alleen een policy voor de service
// role. Controleer dus eerst zelf de toegang tot de klant.
import { createAdminClient } from '@/lib/supabase/server'
import { formatKennisbank, isCustomKey, type KennisbankSection } from '@/lib/kennisbank-questions'

export interface Kennisbank {
  answers: Record<string, string>
  sections: KennisbankSection[]
}

export async function loadKennisbank(clientId: string): Promise<Kennisbank> {
  const { data, error } = await createAdminClient()
    .from('client_knowledge')
    .select('question_key, answer, title, sort_order')
    .eq('client_id', clientId)
  if (error) throw error

  const answers: Record<string, string> = {}
  const sections: KennisbankSection[] = []
  for (const row of data ?? []) {
    if (isCustomKey(row.question_key)) {
      sections.push({ key: row.question_key, title: row.title ?? '', answer: row.answer, sort_order: row.sort_order ?? 0 })
    } else {
      answers[row.question_key] = row.answer
    }
  }
  return { answers, sections }
}

/** Alles als tekst voor een prompt; leeg als er niets is ingevuld. */
export async function loadKennisbankText(clientId: string): Promise<string> {
  const { answers, sections } = await loadKennisbank(clientId)
  return formatKennisbank(answers, sections)
}
