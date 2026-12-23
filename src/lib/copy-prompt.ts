import { ALL_QUESTIONS, type KennisbankSection } from '@/lib/kennisbank-questions'

// De instructies voor de Copy Generator.
//
// Wat het team in de Kennisbank zet, gaat boven onze algemene regels. Daarom
// vervalt een algemene regel (taal, stijl) zodra de Kennisbank er iets over
// zegt: twee regels die elkaar tegenspreken, volgt de AI geen van beide goed.

// Antwoorden die bepalen hoe er geschreven wordt, in volgorde van belang.
const WRITING_KEYS = ['verboden', 'gevoelig', 'taal', 'toon', 'toon_platform', 'caption_lengte', 'uitdrukkingen', 'formats', 'copy_goed', 'copy_slecht']
// Achtergrond bij de klant. De rest (contactpersonen, goedkeuring, KPI's …)
// blijft weg: dat leidt alleen af en hoort niet in een post.
const BACKGROUND_KEYS = ['oneliner', 'missie', 'doelgroep', 'onderscheid', 'platformen', 'producten', 'partnerships', 'themas', 'extra']

const MOTM_KEYWORDS = ['motm', 'man of the match', 'man of the game', 'speler van de wedstrijd', 'beste speler']

// Vaste feedback gaat bij elke vraag mee, dus er staat een grens op.
export const FEEDBACK_MAX_COUNT = 100
export const FEEDBACK_MAX_LENGTH = 1000

export interface CopyPromptInput {
  clientName: string
  copyTypeName?: string | null
  /** Alles wat de gebruiker in dit gesprek vroeg. */
  brief?: string | null
  examples: { content: string; platform: string | null }[]
  kennisbank: { answers: Record<string, string>; sections: KennisbankSection[] } | null
  /** Vaste feedback van het team, nieuwste eerst. */
  feedback?: { feedback: string; example: string | null }[]
}

export function buildCopyPrompt({ clientName, copyTypeName, brief, examples, kennisbank, feedback = [] }: CopyPromptInput): string {
  const answers = kennisbank?.answers ?? {}
  const has = (key: string) => !!answers[key]?.trim()
  const list = (keys: string[]) => keys.filter(has)
    .map(key => `### ${ALL_QUESTIONS.find(q => q.key === key)?.question ?? key}\n${answers[key].trim()}`)
    .join('\n\n')

  const agreements = list(WRITING_KEYS)
  const background = list(BACKGROUND_KEYS)
  const sections = (kennisbank?.sections ?? [])
    .filter(s => s.title?.trim() && s.answer?.trim())
    .sort((a, b) => a.sort_order - b.sort_order)
    .map(s => `### ${s.title.trim()}\n${s.answer.trim()}`)
    .join('\n\n')
  const hasKennisbank = !!(agreements || background || sections)

  const language = clientName === 'Unibet Experts'
    ? 'Schrijf ALTIJD in het Engels, zonder uitzondering. Gebruik NOOIT Nederlandse woorden of zinnen, ook niet gedeeltelijk.'
    : has('taal')
      ? 'Taal: volg exact de taalafspraak hierboven. De taal van de brief zegt niets over de taal van de copy. Mag het in meerdere talen of in een mix, kies dan per optie wat bij het onderwerp past en varieer waar de afspraak dat toelaat.'
      : 'Schrijf altijd in het Nederlands tenzij de klant duidelijk Franstalig is'

  const isMOTM = clientName === 'Pro League' && MOTM_KEYWORDS.some(k => (brief ?? '').toLowerCase().includes(k))

  const blocks = [
    `Je bent een ervaren copywriter voor ${clientName}, een klant van SporthouseGroup (Belgisch sport marketing en media bedrijf).

Je taak is om copy te schrijven die perfect aansluit bij de identiteit van ${clientName}.`,
    typeInstruction(copyTypeName),
    background && `## ACHTERGROND BIJ ${clientName.toUpperCase()}\nOm de klant te begrijpen, niet om letterlijk over te nemen.\n\n${background}`,
    sections && `## OVERIGE AFSPRAKEN\nGebruik wat op de tekst van een post slaat (zoals hashtags, taglines en wat niet mag). Richtlijnen over beeld, montage, planning of kanalen zijn voor het team: verwerk of vermeld die niet.\n\n${sections}`,
    examples.length > 0 && `## STIJLVOORBEELDEN${copyTypeName ? ` — ${copyTypeName.toUpperCase()}` : ''}\n${examples.map((e, i) => `${i + 1}. ${e.platform ? `[${e.platform}] ` : ''}${e.content}`).join('\n\n')}`,
    agreements && `## SCHRIJFAFSPRAKEN MET ${clientName.toUpperCase()} (VERPLICHT)\n${agreements}`,
    feedback.length > 0 && `## FEEDBACK VAN HET TEAM (VERPLICHT)
Opmerkingen op eerdere copy, nieuwste eerst. Ze gelden voor alles wat je voor ${clientName} schrijft, niet enkel voor het onderwerp van toen. Spreken twee punten elkaar tegen, volg dan het nieuwste.

${feedback.map(f => `- ${f.feedback}${f.example ? `\n  (Ging over deze eerdere copy: "${f.example.replace(/\s+/g, ' ')}")` : ''}`).join('\n')}`,
    `## REGELS
${[
  hasKennisbank && 'De afspraken met de klant gelden voor elke optie, vanaf de eerste, en ook bij elke aanpassing achteraf. Ze gaan boven je eigen gewoontes en boven de stijlvoorbeelden.',
  hasKennisbank && 'Wat verboden of te vermijden is, gebruik je nooit, ook niet als de brief erom vraagt. Schrijf dan een versie die wel mag. Bij andere punten, zoals lengte, mag de brief uitdrukkelijk iets anders vragen.',
  feedback.length > 0 && 'De feedback van het team weegt zwaarder dan de stijlvoorbeelden en je eigen smaak. Alleen wat verboden is, gaat daar nog boven. Neem de eerdere copy die erbij staat niet over.',
  language,
  has('caption_lengte') && 'Houd je aan de afgesproken lengte van een caption. Hashtags tellen niet mee.',
  has('uitdrukkingen') && 'Gebruik vaste hashtags en uitdrukkingen precies zoals ze geschreven staan, en alleen die bij het onderwerp van de brief passen. Verzin geen hashtags die op een vaste lijken.',
  isMOTM && 'Zet #jupilerMOTM in elke optie, op de plaats waar hashtags in de voorbeelden staan, en anders achteraan.',
  examples.length > 0
    ? 'Match de toon, stijl en lengte van de stijlvoorbeelden, zolang dat niet botst met de afspraken'
    : !has('toon') && 'Er zijn nog geen stijlvoorbeelden: schrijf in een algemene professionele stijl',
  'Geen generieke of saaie teksten: elke optie bevat iets dat alleen bij deze brief en deze klant past. Zou een zin ook bij een andere club, sporter of sponsor kunnen staan, herschrijf hem dan',
  'Geef elke optie een eigen invalshoek (bv. het moment, de emotie, een vraag, humor, een cijfer uit de brief, de fan). Tien keer dezelfde zin in andere woorden is fout',
  'Schrijf zoals mensen op social media praten: gewone woorden, concreet, geen reclametaal, geen holle superlatieven, en geen vertaald Engels',
  'Verzin geen feiten, scores, namen of cijfers die niet in de brief staan',
  'Als een platform opgegeven is, respecteer dan de conventies van dat platform (hashtags voor Instagram, kortere tekst voor Twitter/X, professioneler voor LinkedIn)',
  'Bij een brief, ook een nieuwe brief later in het gesprek: geef altijd exact 10 genummerde opties (1. t/m 10.), elk duidelijk gescheiden',
  'Bij een vraag om aanpassing: geef alleen de aangepaste of nieuwe opties, genummerd vanaf 1',
  hasKennisbank && 'Loop voor je antwoordt elke optie na op taal, toon, lengte, hashtags en verboden onderwerpen, en herschrijf wat niet klopt. Geef alleen de opties zelf, zonder uitleg over de controle of de afspraken.',
].filter(Boolean).map(rule => `- ${rule}`).join('\n')}`,
  ]
  return blocks.filter(Boolean).join('\n\n')
}

function typeInstruction(copyTypeName?: string | null): string {
  if (!copyTypeName) return ''
  if (copyTypeName !== 'Titel + Caption') {
    return `TYPE: ${copyTypeName} — Pas het formaat, de lengte en de stijl volledig aan op dit type. Interpreteer het logisch (bv. "Titels": kort en pakkend, max 6 woorden; "Captions": begeleidende tekst bij beeld, conversationeel).`
  }
  return `TYPE: Titel + Caption — Genereer telkens een gecombineerde optie die bestaat uit twee onderdelen:
1. TITEL: Een korte, pakkende tekst die op de foto zelf komt (max 6 woorden, impactvol, geen volledige zin nodig).
2. CAPTION: De begeleidende tekst die bij de post hoort (conversationeel, mag langer zijn, mag hashtags bevatten).

Formatteer elke optie ALTIJD exact zo:
**TITEL:** [de titel]
**CAPTION:** [de caption]

Geef 10 genummerde opties, elk met deze structuur.`
}
