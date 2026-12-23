// Lezen en controleren van de welkompagina. Via de admin-client: welcome_page
// is niet rechtstreeks leesbaar, dus controleer eerst zelf het recht.
import { z } from 'zod'
import { createAdminClient } from '@/lib/supabase/server'
import {
  CATEGORY_KEYS, COLOR_KEYS, DEFAULT_WELCOME, ICON_KEYS, LAYOUT_KEYS, LIMITS, type WelcomeContent,
} from '@/lib/welcome-page'

const id = z.string().min(1).max(60)
const short = z.string().trim().max(LIMITS.short)
const required = short.min(1)
const text = z.string().trim().max(LIMITS.text)
const base = { id, title: required, icon: z.enum(ICON_KEYS), color: z.enum(COLOR_KEYS) }

export const welcomeSchema = z.object({
  badge: short,
  title: required,
  intro: text,
  blocks: z.array(z.discriminatedUnion('type', [
    z.object({ ...base, type: z.literal('tekst'), text }),
    z.object({
      ...base, type: z.literal('items'), layout: z.enum(LAYOUT_KEYS),
      items: z.array(z.object({ id, title: required, text })).max(LIMITS.items),
    }),
    z.object({ ...base, type: z.literal('klanten'), category: z.enum(CATEGORY_KEYS) }),
  ])).max(LIMITS.blocks),
  closing: text,
})

export interface StoredWelcome {
  content: WelcomeContent
  /** 0 = nog nooit bewaard. */
  version: number
}

// Lukt het lezen niet, dan krijgt de stagiair de standaardtekst in plaats van
// een foutpagina. Bewaren blijft veilig: versie 0 kan geen bestaande rij
// overschrijven.
export async function loadWelcome(): Promise<StoredWelcome> {
  const { data, error } = await createAdminClient()
    .from('welcome_page').select('content, version').eq('id', 1).maybeSingle()
  if (error) console.error('Welkompagina lezen mislukt:', error.message)
  if (!data) return { content: DEFAULT_WELCOME, version: 0 }

  const parsed = welcomeSchema.safeParse(data.content)
  if (!parsed.success) {
    console.error('Bewaarde welkompagina is ongeldig:', parsed.error.message)
    return { content: DEFAULT_WELCOME, version: data.version }
  }
  return { content: parsed.data, version: data.version }
}
