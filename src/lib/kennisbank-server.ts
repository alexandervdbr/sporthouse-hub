// De ingevulde kennisbank van een klant als tekst voor een AI-prompt; leeg als
// er niets is. Gooit een fout als het lezen mislukt.
//
// Via de admin-client: client_knowledge heeft alleen een policy voor de service
// role. Controleer dus eerst zelf de toegang tot de klant.
import { createAdminClient } from '@/lib/supabase/server'
import { formatKennisbank, isCustomKey } from '@/lib/kennisbank-questions'

export async function loadKennisbankText(clientId: string): Promise<string> {
  const { data, error } = await createAdminClient()
    .from('client_knowledge')
    .select('question_key, answer, title, sort_order')
    .eq('client_id', clientId)
  if (error) throw error

  const answers: Record<string, string> = {}
  const sections: { key: string; title: string; answer: string; sort_order: number }[] = []
  for (const row of data ?? []) {
    if (isCustomKey(row.question_key)) {
      sections.push({ key: row.question_key, title: row.title ?? '', answer: row.answer, sort_order: row.sort_order ?? 0 })
    } else {
      answers[row.question_key] = row.answer
    }
  }
  return formatKennisbank(answers, sections)
}
