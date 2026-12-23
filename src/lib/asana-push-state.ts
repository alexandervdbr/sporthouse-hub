// Onthoudt per rij welke taken al in Asana staan (Content Planner en Briefing
// Builder). Lukt een push maar half, dan stuurt een tweede poging alleen wat
// nog ontbreekt. Zonder dit kreeg elke rij opnieuw een taak, ook de gelukte.
//
// De Content Planner bewaart dit in content_planner_rows, de Briefing Builder in
// localStorage van de browser.

export interface PlannerPushed { pm?: boolean; designer?: boolean }

export function plannerDone(pushed: PlannerPushed | undefined): boolean {
  return !!pushed?.pm && !!pushed?.designer
}

export function mergePlannerPushed(
  pushed: PlannerPushed | undefined,
  result: { pm: { ok: boolean }; designer: { ok: boolean } },
): PlannerPushed {
  return { pm: !!pushed?.pm || result.pm.ok, designer: !!pushed?.designer || result.designer.ok }
}

// Na een push ruimt "Verstuurde posts wissen" alleen op wat volledig in Asana
// staat. Al de rest blijft, behalve lege rijen.
export function plannerUnsent<T extends { title: string; date: string; notes: string; pushed?: PlannerPushed }>(rows: T[]): T[] {
  return rows.filter(r => !plannerDone(r.pushed) && !!(r.title.trim() || r.date || r.notes.trim()))
}

// Een andere titel of datum is een andere post en moet dus opnieuw kunnen. Een
// andere designer raakt alleen de taak van de designer.
export function plannerPushedAfterEdit(pushed: PlannerPushed | undefined, field: string): PlannerPushed | undefined {
  if (field === 'title' || field === 'date') return undefined
  if (field === 'designer' && pushed) return { ...pushed, designer: false }
  return pushed
}

export function briefingPushedAfterEdit(pushed: boolean | undefined, field: string): boolean | undefined {
  return field === 'title' || field === 'assignee' || field === 'deadline' ? undefined : pushed
}
