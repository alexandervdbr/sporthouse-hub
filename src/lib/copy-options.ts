// Splitst het antwoord van de Copy Generator in losse opties. Alleen nummers in
// de juiste volgorde (1, 2, 3 …) tellen, zodat een zin die toevallig met
// "2026." begint niets breekt. Wat vóór optie 1 staat, is inleiding.
export function parseOptions(text: string): string[] {
  const options: string[][] = []
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*(?:#+\s*)?(\*\*)?(\d{1,2})[.)](\*\*)?(?:\s+(.*)|$)/)
    if (match && Number(match[2]) === options.length + 1) {
      // "**1. Titel**": het openende vet stond vóór het nummer.
      options.push([`${match[1] && !match[3] ? '**' : ''}${match[4] ?? ''}`])
    } else if (options.length > 0) {
      options[options.length - 1].push(line)
    }
  }
  if (options.length < 2) return [text.trim()]
  return options.map(lines => lines.join('\n').replace(/\n\s*-{3,}\s*$/, '').trim())
}
