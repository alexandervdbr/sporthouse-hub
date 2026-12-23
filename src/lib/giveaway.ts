// Logica van de Giveaway Tool, los van het scherm zodat ze te testen is.

export interface GiveawayComment {
  comment_id: string
  created_at: string
  profile_pic_url: string
  text: string
  user_id: string
  username: string
}

// Kleine letters en zonder accenten: "Mbappé" en "mbappe" zijn hetzelfde. Ook
// een score telt hoe ze ook getypt is: "3 - 1" en "3–1" zijn "3-1".
function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
    .replace(/(?<=\p{N})\s*[-–—]\s*(?=\p{N})/gu, '-')
}

// Zoekt het antwoord als heel woord, niet als stukje van een ander woord.
// Met gewoon "bevat" keurde het antwoord "1" ook "10" en "21" goed.
//
// Begint of eindigt het antwoord met een cijfer, dan mag er ook geen cijfer
// aan vasthangen via een leesteken: "1" is niet het antwoord in "1-0" of "2,1".
export function isCorrect(text: string, answers: string[]): boolean {
  const haystack = normalize(text)
  return answers.some(raw => {
    const answer = normalize(raw)
    if (!answer) return false
    const escaped = answer.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const before = /^\p{N}/u.test(answer) ? '(?<![\\p{L}\\p{N}])(?<!\\p{N}[.,:\\-])' : '(?<![\\p{L}\\p{N}])'
    const after = /\p{N}$/u.test(answer) ? '(?![\\p{L}\\p{N}])(?![.,:\\-]\\p{N})' : '(?![\\p{L}\\p{N}])'
    return new RegExp(before + escaped + after, 'u').test(haystack)
  })
}

// Rijen zonder gebruikersnaam of tekst (afgekapte of halve CSV-regels) kunnen
// niet meedoen en lieten de tool vroeger crashen.
export function usableComments(rows: Partial<GiveawayComment>[]): GiveawayComment[] {
  return rows.filter((r): r is GiveawayComment =>
    typeof r.username === 'string' && r.username.trim() !== '' && typeof r.text === 'string')
}

// Eén deelname per persoon: de eerste juiste reactie telt. Zonder antwoord doet
// iedereen mee die reageerde.
export function eligibleComments(comments: GiveawayComment[], correctAnswer: string): GiveawayComment[] {
  const everyone = !correctAnswer.trim()
  const answers = correctAnswer.split(',').filter(a => a.trim())
  const seen = new Set<string>()
  return comments.filter(c => {
    if (!everyone && !isCorrect(c.text, answers)) return false
    const key = c.username.trim().toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// Bij "opnieuw kiezen" doet wie al getrokken is niet meer mee, tenzij iedereen
// al aan de beurt was.
export function drawCandidates(eligible: GiveawayComment[], drawn: GiveawayComment[]): GiveawayComment[] {
  const others = eligible.filter(c => !drawn.includes(c))
  return others.length > 0 ? others : eligible
}
