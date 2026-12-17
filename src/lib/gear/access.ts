import { hasOpenSection, isAdminUser } from '@/lib/auth-permissions'

// Wat iemand mag in de materiaalplanner, met de sleutels van de module
// Materiaal (src/lib/access-roles.ts). Zelfde regels als gear_can() in de
// database (0071): "open" zoals pré-assist, behalve voor freelancer-accounts.
//
// Dit is voor het scherm en een vroege 403 in de API; de database
// controleert het opnieuw.

type User = Parameters<typeof hasOpenSection>[0]

export interface GearAccess {
  /** Planner en catalogus zien. */
  view: boolean
  /** Boeken; elke boeking wijzigen of annuleren (ook van een ander, ook afgelopen); defect of beperkt melden. */
  book: boolean
  /** Catalogus beheren, herstellen, uit dienst nemen. */
  manageCatalog: boolean
  /** De volgorde van de categorieën slepen: alleen platformbeheerders (admin), niet het niveau Beheren. */
  reorderCategories: boolean
  /** Statistieken (/materiaal/statistieken): niveau Beheren. */
  stats: boolean
}

const NONE: GearAccess = { view: false, book: false, manageCatalog: false, reorderCategories: false, stats: false }

export function gearAccess(user: User): GearAccess {
  if (!user) return NONE
  if ((user.app_metadata as Record<string, unknown> | undefined)?.freelancer === true) return NONE
  return {
    view:           hasOpenSection(user, 'materiaal'),
    book:           hasOpenSection(user, 'materiaal_reserveren'),
    manageCatalog:  hasOpenSection(user, 'materiaal_toevoegen'),
    reorderCategories: isAdminUser(user),
    stats:          hasOpenSection(user, 'stats_materiaal'),
  }
}
