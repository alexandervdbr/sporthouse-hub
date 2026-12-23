// Tools per klant.
//
// Elke tool die een klant kan hebben, staat in TOOL_CATALOG hieronder. Of
// een klant een tool heeft, bepaalt de standaard van die tool, tenzij een
// admin het voor die klant anders heeft ingesteld (tabel client_tools,
// migratie 0108). Dat instellen kan op de toolpagina van de klant ("Tools
// beheren") en in Beheer → Klanten.
//
// Daarbovenop komt per gebruiker nog de vraag of hij de tool mag zien
// (Welkom, Financiën, …): `canSee` hieronder. Beide moeten ja zeggen.
//
// Interne tools (`internal`) horen bij Sporthouse zelf: ze staan daar altijd
// aan, bestaan bij geen andere klant en zijn niet aan of uit te zetten.
//
// Een nieuwe tool toevoegen:
// 1. zet hem in TOOL_CATALOG, met een standaard;
// 2. roep requireClientTool(…) aan in zijn pagina onder
//    src/app/(app)/clients/[id]/ — de test in
//    __tests__/client-tools.test.ts faalt als je dat vergeet.
//
// Geen server-only imports: het dashboard en de schakelaars lezen dit ook.
import type { Client } from '@/types/database'
import { FolderOpen, Mic, PenLine, BrainCircuit, Gift, Scissors, CalendarDays, CalendarRange, GraduationCap, BarChart2, Landmark, ClipboardList, LayoutList, Search, FileText, Sparkles, BookOpen } from 'lucide-react'
import { BIOCARTIS_ENABLED, BRIEFING_BUILDER_ENABLED, LIVESHIFT_ENABLED, PROJECTKALENDER_ENABLED, VERGADERINGEN_ENABLED } from '@/lib/features'

export interface ToolPermissions {
  isAdmin: boolean
  canSeeWelkom: boolean
  canSeeFinancien: boolean
  canSeeAdministratie: boolean
}

// Wanneer een klant de tool heeft zolang niemand iets instelde.
//   all     — elke klant
//   podcast — klanten in de categorie podcast
//   none    — niemand; een admin zet hem per klant aan
export type ToolDefault = 'all' | 'podcast' | 'none'

export interface ToolDefinition {
  id: string
  label: string
  description: string
  icon: React.ElementType
  color: string
  href: (clientId: string) => string
  defaultOn: ToolDefault
  internal?: boolean
  // Staat tijdelijk voor iedereen uit (src/lib/features.ts): niemand heeft
  // hem en hij verschijnt niet bij de schakelaars.
  disabled?: boolean
  canSee?: (perms: ToolPermissions) => boolean
}

// Tools die bij een klant aan of uit staan, afwijkend van de standaard.
// Ontbreekt een tool, dan geldt zijn standaard.
export type ToolOverrides = Record<string, boolean>

export type ToolClient = Pick<Client, 'name' | 'category'>

const INTERNAL_CLIENT = 'Sporthouse'

const at = (segment: string) => (id: string) => `/clients/${id}/${segment}`

export const TOOL_CATALOG: ToolDefinition[] = [
  {
    id: 'meetings',
    label: 'Vergaderingen',
    description: 'Neem vergaderingen op, bekijk live transcriptie en genereer een AI-samenvatting.',
    icon: Mic,
    color: '#3A913F',
    href: at('meetings'),
    defaultOn: 'all',
    disabled: !VERGADERINGEN_ENABLED,
  },
  {
    id: 'expert',
    label: 'Expert AI',
    description: 'Chat met een AI die alles weet over deze organisatie — processen, mensen, aanpak en strategie.',
    icon: BrainCircuit,
    color: '#7c3aed',
    href: at('expert'),
    defaultOn: 'all',
  },
  {
    id: 'copy',
    label: 'Copy Generator',
    description: 'Genereer social media copy op basis van een brief en verfijn via AI-chat.',
    icon: PenLine,
    color: '#3A913F',
    href: at('copy'),
    defaultOn: 'all',
  },
  {
    id: 'calendar',
    label: 'Content Kalender',
    description: 'Plan social media posts per dag en platform — van concept tot gepost.',
    icon: CalendarDays,
    color: '#0ea5e9',
    href: at('calendar'),
    defaultOn: 'all',
  },
  {
    id: 'events',
    label: 'Projectkalender',
    description: 'Overzicht van events, shoots, wedstrijden en deadlines.',
    icon: CalendarRange,
    color: '#a855f7',
    href: at('events'),
    defaultOn: 'all',
    disabled: !PROJECTKALENDER_ENABLED,
  },
  {
    id: 'files',
    label: 'Bestanden',
    description: 'Upload, zoek en download bestanden van elk bestandstype.',
    icon: FolderOpen,
    color: '#3A913F',
    href: at('files'),
    defaultOn: 'all',
  },
  {
    id: 'snippets',
    label: 'Mogelijke Snippets',
    description: 'Plak een transcript en AI selecteert de sterkste fragmenten voor Instagram Reels, TikTok en YouTube Shorts.',
    icon: Scissors,
    color: '#a21caf',
    href: at('snippets'),
    defaultOn: 'podcast',
  },
  {
    id: 'briefing-builder',
    label: 'Briefing Builder',
    description: 'Stel taken op met een volledige briefing en push ze naar Asana of kopieer ze per mail.',
    icon: FileText,
    color: '#0ea5e9',
    href: at('briefing-builder'),
    defaultOn: 'none',
    disabled: !BRIEFING_BUILDER_ENABLED,
  },
  {
    id: 'giveaway',
    label: 'Giveaway Tool',
    description: 'Upload de scraped reacties als CSV, filter op correct antwoord en kies automatisch een winnaar.',
    icon: Gift,
    color: '#057a55',
    href: at('giveaway'),
    defaultOn: 'none',
  },
  {
    id: 'content-planner',
    label: 'Content Planner',
    description: 'Plan posts tijdens de meeting en push ze in één klik naar Asana — inclusief WhatsApp-export.',
    icon: LayoutList,
    color: '#057a55',
    href: at('content-planner'),
    defaultOn: 'none',
  },
  {
    id: 'club-lookup',
    label: 'Club Lookup',
    description: 'Zoek de juiste interne benaming voor elke club — eén klik om te kopiëren, met seizoensupdate.',
    icon: Search,
    color: '#057a55',
    href: at('club-lookup'),
    defaultOn: 'none',
  },
  {
    id: 'liveshift',
    label: 'Live Shift',
    description: 'Genereer social media posts — Instagram (4:5) en Twitter (16:9).',
    icon: Sparkles,
    color: '#f97316',
    href: at('liveshift'),
    defaultOn: 'none',
    disabled: !LIVESHIFT_ENABLED,
  },
  {
    id: 'biocartis',
    label: 'Biocartis Instructies',
    description: 'Upload werkinstructies als PDF en stel vragen over de inhoud via AI.',
    icon: BookOpen,
    color: '#14b8a6',
    href: at('biocartis'),
    defaultOn: 'none',
    disabled: !BIOCARTIS_ENABLED,
  },
  // ── Intern: alleen bij Sporthouse, altijd aan ──
  {
    id: 'welcome',
    label: 'Welkom stagiair',
    description: 'Alles wat je moet weten als je start bij Sporthouse — klanten, team, tools en praktische info.',
    icon: GraduationCap,
    color: '#f59e0b',
    href: () => `/welcome`,
    defaultOn: 'none',
    internal: true,
    canSee: p => p.canSeeWelkom,
  },
  {
    id: 'analytics',
    label: 'Analytics',
    description: 'Website statistieken van sporthouse.be — sessies, gebruikers, verkeersbronnen en trends.',
    icon: BarChart2,
    color: '#0ea5e9',
    href: at('analytics'),
    defaultOn: 'none',
    internal: true,
    canSee: p => p.isAdmin,
  },
  {
    id: 'finance',
    label: 'Financiën',
    description: 'Financiële documenten uploaden en raadplegen — facturen, budgetten en rapporten.',
    icon: Landmark,
    color: '#0ea5e9',
    href: at('finance'),
    defaultOn: 'none',
    internal: true,
    canSee: p => p.canSeeFinancien,
  },
  {
    id: 'administration',
    label: 'Administratie',
    description: 'Administratieve documenten uploaden en raadplegen — contracten, HR en beleid.',
    icon: ClipboardList,
    color: '#a855f7',
    href: at('administration'),
    defaultOn: 'none',
    internal: true,
    canSee: p => p.canSeeAdministratie,
  },
]

export function findTool(toolId: string): ToolDefinition | undefined {
  return TOOL_CATALOG.find(t => t.id === toolId)
}

// Tools die een admin per klant aan of uit kan zetten.
export const MANAGEABLE_TOOLS = TOOL_CATALOG.filter(t => !t.internal && !t.disabled)

export function isManageableTool(toolId: string): boolean {
  return MANAGEABLE_TOOLS.some(t => t.id === toolId)
}

export function isDefaultOn(tool: ToolDefinition, client: ToolClient): boolean {
  if (tool.defaultOn === 'all') return true
  if (tool.defaultOn === 'podcast') return client.category === 'podcast'
  return false
}

// Heeft deze klant deze tool? (Los van wie er kijkt.)
export function clientHasTool(client: ToolClient, toolId: string, overrides: ToolOverrides): boolean {
  const tool = findTool(toolId)
  if (!tool || tool.disabled) return false
  if (tool.internal) return client.name === INTERNAL_CLIENT
  return overrides[toolId] ?? isDefaultOn(tool, client)
}

// De tools die deze gebruiker bij deze klant ziet, in catalogusvolgorde.
// Gedeeld door de toolpagina van de klant en de favorieten op het dashboard.
export function getAvailableTools(client: ToolClient, perms: ToolPermissions, overrides: ToolOverrides): ToolDefinition[] {
  return TOOL_CATALOG.filter(t =>
    clientHasTool(client, t.id, overrides) && (t.canSee ? t.canSee(perms) : true))
}

// Rijen uit client_tools → overrides. Onbekende of interne tools vallen weg,
// zodat een tool die uit de catalogus verdween niets meer kan aanzetten.
export function toOverrides(rows: { tool_id: string; enabled: boolean }[] | null | undefined): ToolOverrides {
  const out: ToolOverrides = {}
  for (const r of rows ?? []) {
    if (isManageableTool(r.tool_id)) out[r.tool_id] = r.enabled === true
  }
  return out
}

// Idem, maar voor rijen van meerdere klanten tegelijk (dashboard).
export function toOverridesByClient(
  rows: { client_id: string; tool_id: string; enabled: boolean }[] | null | undefined,
): Record<string, ToolOverrides> {
  const out: Record<string, ToolOverrides> = {}
  for (const r of rows ?? []) {
    if (!isManageableTool(r.tool_id)) continue
    ;(out[r.client_id] ??= {})[r.tool_id] = r.enabled === true
  }
  return out
}
