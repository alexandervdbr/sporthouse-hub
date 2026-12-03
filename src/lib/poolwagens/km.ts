// Kilometerstanden bij vertrek en aankomst. De database controleert dit
// opnieuw (0077); hier staat het voor een directe melding in het formulier.

export function arrivalKmError(departureKm: number, arrivalKm: number | null): string | null {
  if (arrivalKm === null) return 'Vul de kilometerstand bij aankomst in.'
  if (arrivalKm < departureKm) {
    return `De kilometerstand bij aankomst (${arrivalKm}) moet minstens die bij vertrek (${departureKm}) zijn.`
  }
  return null
}

export function drivenKm(departureKm: number | null, arrivalKm: number | null): number | null {
  return departureKm === null || arrivalKm === null ? null : arrivalKm - departureKm
}

/** Vanaf hoeveel km een rit "opvallend lang" is: dan vraagt het formulier of het klopt. */
export const LONG_TRIP_KM = 1000

/** Een waarschuwing (geen fout) bij een opvallend lange rit, zoals bij een nulletje te veel. */
export function longTripWarning(departureKm: number | null, arrivalKm: number | null): string | null {
  const driven = drivenKm(departureKm, arrivalKm)
  if (driven === null || driven <= LONG_TRIP_KM) return null
  return `Dat is een rit van ${driven.toLocaleString('nl-BE')} km. Klopt dat? Controleer of er geen cijfer te veel staat.`
}
