export interface Snippet {
  quote: string
  reden: string
  platform: string[]
  toon: string
}

// Leest de snippets uit het antwoord van de AI. Is het antwoord afgekapt, dan
// blijven de snippets die wel volledig zijn over.
export function parseSnippets(raw: string): Snippet[] {
  const start = raw.indexOf('[')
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
