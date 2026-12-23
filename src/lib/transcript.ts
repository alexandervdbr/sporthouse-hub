// Maakt van een ondertitelbestand (.vtt, .srt) gewone tekst: zonder tijdcodes,
// volgnummers en opmaak. Sprekers blijven staan. Gewone tekst blijft zoals ze is.
export function cleanTranscript(raw: string): string {
  const text = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!/^.*\d{2}:\d{2}[.,]\d{3}\s*-->/m.test(text)) return text.trim()

  const out: string[] = []
  for (const block of text.split(/\n{2,}/)) {
    const lines = block.split('\n')
    const cue = lines.findIndex(l => l.includes('-->'))
    if (cue === -1) continue // kop (WEBVTT), NOTE of STYLE
    const spoken = lines.slice(cue + 1)
      .map(l => l.replace(/<v(?:\.[^\s>]*)?\s+([^>]+)>/g, '$1: ').replace(/<[^>]+>/g, '').trim())
      .filter(Boolean)
      .join(' ')
    if (spoken && spoken !== out[out.length - 1]) out.push(spoken)
  }
  return out.join('\n')
}
