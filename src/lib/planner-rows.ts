// De gedeelde planning van de Content Planner. Iedereen werkt op zijn eigen
// scherm verder en stuurt alleen de velden die hij wijzigde; dit bestand voegt
// samen wat op het scherm staat met wat de server teruggeeft.
import { plannerDone, type PlannerPushed } from '@/lib/asana-push-state'

export const PLANNER_FIELDS = ['date', 'title', 'designer', 'notes'] as const
export type PlannerField = (typeof PLANNER_FIELDS)[number]
export type PlannerEdit = Partial<Record<PlannerField, string>>
export type PlannerEdits = Record<string, PlannerEdit>

/** Zoals de server een post teruggeeft. */
export interface SharedRow {
  id: string
  date: string
  title: string
  designer: string
  notes: string
  pushed?: PlannerPushed
}

/** Zoals ze op het scherm staat. */
export interface PlannerRow extends SharedRow { notesOpen: boolean }

/** Een rij met alleen een (standaard)designer telt als leeg. */
export function isEmptyRow(r: { title: string; date: string; notes: string }): boolean {
  return !r.title.trim() && !r.date && !r.notes.trim()
}

/**
 * Voegt de stand van de server samen met het scherm.
 *
 * - `edits`: wat hier gewijzigd is en de server nog niet verwerkt heeft; dat wint.
 * - `known`: posts waarvan de server het bestaan al bevestigde. Ontbreekt zo'n
 *   post nu, dan heeft een collega ze verwijderd.
 * - `touched`: posts waar hier net in getypt werd. Die verdwijnen niet onder je
 *   handen, maar komen in `revived` zodat ze opnieuw bewaard worden.
 */
export function mergeRows(
  local: PlannerRow[],
  server: SharedRow[],
  { edits, deleted, known, touched }: { edits: PlannerEdits; deleted: Set<string>; known: Set<string>; touched: Set<string> },
): { rows: PlannerRow[]; revived: string[] } {
  const byId = new Map(server.map(r => [r.id, r]))
  const revived: string[] = []
  const rows = local.flatMap(row => {
    const theirs = byId.get(row.id)
    if (theirs) return [{ ...row, ...theirs, pushed: theirs.pushed, ...edits[row.id] }]
    if (!known.has(row.id)) return [row]
    if (!touched.has(row.id)) return []
    revived.push(row.id)
    return [row]
  })
  const shown = new Set(local.map(r => r.id))
  for (const r of server) {
    if (!shown.has(r.id) && !deleted.has(r.id)) rows.push({ ...r, notesOpen: false })
  }
  // Lege invulrijen horen onder de posts, niet ertussen.
  return { rows: [...rows.filter(r => known.has(r.id) || byId.has(r.id) || !isEmptyRow(r)), ...rows.filter(r => !known.has(r.id) && !byId.has(r.id) && isEmptyRow(r))], revived }
}

/**
 * Welke posts uit de oude planning (in deze browser) mee moeten naar de gedeelde.
 * Niet wat er al staat, en niet wat verstuurd is en intussen voorbij.
 */
export function rowsToImport(saved: unknown, server: SharedRow[], today: string): Omit<SharedRow, 'id'>[] {
  if (!Array.isArray(saved)) return []
  const key = (r: { date: string; title: string }) => `${r.date}|${r.title.trim().toLowerCase()}`
  const present = new Set(server.map(key))
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  return saved.flatMap(v => {
    if (!v || typeof v !== 'object') return []
    const row = { date: text(v.date), title: text(v.title), designer: text(v.designer), notes: text(v.notes), pushed: v.pushed as PlannerPushed | undefined }
    if (isEmptyRow(row) || present.has(key(row)) || (plannerDone(row.pushed) && row.date < today)) return []
    return [row]
  })
}
