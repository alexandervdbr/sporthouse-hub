export interface Snippet {
  quote: string
  reden: string
  platform: string[]
  toon: string
  /** Staat de quote letterlijk in het transcript? Ontbreekt als dat niet gecontroleerd is. */
  letterlijk?: boolean
}

/** Eén bewaarde zoekbeurt. */
export interface SnippetRun {
  id: string
  title: string
  snippets: Snippet[]
  created_by: string | null
  created_at: string
}

// Alleen de woorden: hoofdletters, leestekens, accenten, tijdcodes en
// sprekersnamen maken een quote niet anders.
function words(text: string): string {
  return ` ${text
    .replace(/[[(]?\b\d{1,2}:\d{2}(:\d{2})?([.,]\d+)?\b[\])]?/g, ' ')
    .replace(/^[ \t]*\p{L}[\p{L}\d .'-]{0,30}:(?=\s)/gmu, ' ')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `
}

/** Zet bij elke snippet of de quote echt in het transcript staat. */
export function checkQuotes(snippets: Snippet[], transcript: string): Snippet[] {
  const source = words(transcript)
  return snippets.map(s => {
    // Een weglating (…) mag, zolang elk stuk er staat, in dezelfde volgorde.
    const parts = s.quote.split(/\[?(?:\.{3}|…)\]?/).map(words).filter(p => p.trim())
    let from = 0
    const letterlijk = parts.length > 0 && parts.every(p => {
      const at = source.indexOf(p, from)
      if (at !== -1) from = at + p.length - 1
      return at !== -1
    })
    return { ...s, letterlijk }
  })
}

// Leest de snippets uit het antwoord van de AI. Is het antwoord afgekapt, dan
// blijven de snippets die wel volledig zijn over.
export function parseSnippets(raw: string): Snippet[] {
  // Niet zomaar de eerste '[': in een inleidende zin kan ook '[…]' staan.
  const start = raw.search(/\[\s*\{/)
  if (start === -1) return []
  const text = raw.slice(start)
  for (let end = text.lastIndexOf('}'); end !== -1; end = end > 0 ? text.lastIndexOf('}', end - 1) : -1) {
    try {
      return (JSON.parse(`${text.slice(0, end + 1)}]`) as unknown[]).flatMap(toSnippet)
    } catch { /* nog een stuk korter proberen */ }
  }
  return []
}

function toSnippet(value: unknown): Snippet[] {
  const v = (value ?? {}) as Record<string, unknown>
  if (typeof v.quote !== 'string' || !v.quote.trim()) return []
  const platform = Array.isArray(v.platform) ? v.platform : [v.platform]
  return [{
    quote: v.quote,
    reden: typeof v.reden === 'string' ? v.reden : '',
    platform: platform.filter((p): p is string => typeof p === 'string' && p !== ''),
    toon: typeof v.toon === 'string' ? v.toon : '',
  }]
}
