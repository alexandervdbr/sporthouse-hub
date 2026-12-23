// De inhoud van de welkompagina voor stagiairs (/welcome). Admins passen ze
// aan op de pagina zelf; ze staat in de tabel welcome_page. Zolang daar niets
// in staat, geldt DEFAULT_WELCOME hieronder.
//
// Geen server-only imports: de editor gebruikt dit bestand ook.

export const WELCOME_ICONS = {
  boek: 'Boek',
  halter: 'Sport',
  gebouw: 'Gebouw',
  mensen: 'Mensen',
  microfoon: 'Microfoon',
  sleutel: 'Tools',
  klok: 'Klok',
  bericht: 'Bericht',
  kalender: 'Kalender',
  locatie: 'Locatie',
  camera: 'Camera',
  auto: 'Auto',
  koffie: 'Koffie',
  ster: 'Ster',
  info: 'Info',
} as const
export type WelcomeIcon = keyof typeof WELCOME_ICONS
export const ICON_KEYS = Object.keys(WELCOME_ICONS) as [WelcomeIcon, ...WelcomeIcon[]]

export const WELCOME_COLORS = {
  '#3A913F': 'Groen',
  '#3b82f6': 'Blauw',
  '#a855f7': 'Paars',
  '#f59e0b': 'Oranje',
  '#ec4899': 'Roze',
  '#ef4444': 'Rood',
} as const
export type WelcomeColor = keyof typeof WELCOME_COLORS
export const COLOR_KEYS = Object.keys(WELCOME_COLORS) as [WelcomeColor, ...WelcomeColor[]]

export const CLIENT_CATEGORIES = { klant: 'Klanten', atleet: 'Atleten', podcast: 'Podcasts' } as const
export type ClientCategory = keyof typeof CLIENT_CATEGORIES
export const CATEGORY_KEYS = Object.keys(CLIENT_CATEGORIES) as [ClientCategory, ...ClientCategory[]]

export const ITEM_LAYOUTS = { kaarten: 'Kaarten', lijst: 'Lijst met bolletjes', rijen: 'Onder elkaar' } as const
export type ItemLayout = keyof typeof ITEM_LAYOUTS
export const LAYOUT_KEYS = Object.keys(ITEM_LAYOUTS) as [ItemLayout, ...ItemLayout[]]

export interface WelcomeItem { id: string; title: string; text: string }

interface BlockBase { id: string; title: string; icon: WelcomeIcon; color: WelcomeColor }
export type WelcomeBlock =
  | BlockBase & { type: 'tekst'; text: string }
  | BlockBase & { type: 'items'; layout: ItemLayout; items: WelcomeItem[] }
  // De lijst zelf komt altijd live uit Klanten; hier staat alleen welke soort.
  | BlockBase & { type: 'klanten'; category: ClientCategory }

export interface WelcomeContent {
  badge: string
  title: string
  intro: string
  blocks: WelcomeBlock[]
  closing: string
}

export const LIMITS = { short: 120, text: 5000, blocks: 30, items: 40 }

export const DEFAULT_WELCOME: WelcomeContent = {
  badge: 'Welkom bij Sporthouse',
  title: 'Welkom stagiair!',
  intro: 'Fijn dat je er bent! Hier lees je wie we zijn, voor wie we werken en welke tools je nodig hebt om vlot te starten. Neem er rustig je tijd voor.',
  blocks: [
    {
      id: 'over', type: 'tekst', title: 'Over Sporthouse', icon: 'boek', color: '#3A913F',
      text: [
        '**Sporthouse** is een sportmarketingbureau dat merken en sporters samenbrengt. We werken voor grote merken, professionele sportclubs, individuele atleten en podcasts.',
        'In ons team gaan creativiteit en strategie hand in hand: van content en social media tot evenementen, communicatie en branding. Geen dag is hetzelfde.',
        'Je zit nu in Sporthouse Hub, ons eigen platform. Hier vind je alles op één plek: klantendossiers, planning, materiaal, poolwagens en meer.',
      ].join('\n\n'),
    },
    {
      id: 'wat', type: 'items', layout: 'kaarten', title: 'Wat we doen', icon: 'halter', color: '#3b82f6',
      items: [
        { id: 'wat-1', title: 'Contentcreatie', text: 'We maken foto’s, video’s, graphics en social posts die klanten en atleten in beeld brengen.' },
        { id: 'wat-2', title: 'Sportmarketing', text: 'We bouwen sterke merken rond sport en sporters, met een doordachte strategie en heldere communicatie.' },
        { id: 'wat-3', title: 'Evenementen', text: 'We bedenken en coördineren sportevenementen en activaties, van het eerste idee tot de dag zelf.' },
        { id: 'wat-4', title: 'Podcast & media', text: 'We produceren sportpodcasts binnen ons eigen netwerk, Friends of Sports.' },
      ],
    },
    { id: 'klanten', type: 'klanten', category: 'klant', title: 'Onze klanten', icon: 'gebouw', color: '#3A913F' },
    { id: 'atleten', type: 'klanten', category: 'atleet', title: 'Atleten', icon: 'mensen', color: '#3b82f6' },
    { id: 'podcasts', type: 'klanten', category: 'podcast', title: 'Friends of Sports — Podcasts', icon: 'microfoon', color: '#a855f7' },
    {
      id: 'tools', type: 'items', layout: 'lijst', title: 'Tools die we gebruiken', icon: 'sleutel', color: '#f59e0b',
      items: [
        { id: 'tools-1', title: 'Sporthouse Hub', text: 'Dit platform: klanten, planning, materiaal, poolwagens en team.' },
        { id: 'tools-2', title: 'Asana', text: 'Hier plannen we onze taken in. Ook jij krijgt toegang.' },
        { id: 'tools-3', title: 'Mijn gedacht!', text: 'Onze verzameling Instagram-posts en reels, voor als je inspiratie zoekt. Je vindt ze in de Hub.' },
        { id: 'tools-4', title: 'Pré-assist', text: 'Hier dien je content en inspiratie in voor de volgende sessie. Ook in de Hub.' },
        { id: 'tools-5', title: 'Google Photos', text: 'Onze foto’s, met een snelkoppeling in het menu van de Hub.' },
        { id: 'tools-6', title: 'WhatsApp', text: 'Voor snel overleg en updates met het team.' },
      ],
    },
    {
      id: 'praktisch', type: 'items', layout: 'rijen', title: 'Praktische info', icon: 'klok', color: '#ec4899',
      items: [
        { id: 'praktisch-1', title: 'Werkuren', text: 'We volgen de gewone kantooruren, maar gaan er flexibel mee om. Spreek je uren af met je contactpersoon.' },
        { id: 'praktisch-2', title: 'Vragen?', text: 'Blijf er niet mee zitten. Spreek je contactpersoon aan of stuur een berichtje via WhatsApp.' },
        { id: 'praktisch-3', title: 'Initiatief', text: 'We houden van mensen die meedenken. Heb je een idee? Kom ermee af, niets is te gek.' },
      ],
    },
  ],
  closing: 'Nog vragen of is iets onduidelijk? Spreek je contactpersoon aan of stuur een berichtje via WhatsApp.',
}

/** Een element een plaats verschuiven; buiten de lijst verandert er niets. */
export function moveItem<T>(list: T[], index: number, by: -1 | 1): T[] {
  const to = index + by
  if (to < 0 || to >= list.length) return list
  const next = [...list]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}
