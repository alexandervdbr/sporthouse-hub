'use client'

import { useState } from 'react'
import { AlertTriangle, Check, Loader2 } from 'lucide-react'
import { ACCENT, ErrorLine, buttonCls, inputCls, labelCls, send } from './ui'
import { arrivalKmError } from '@/lib/poolwagens/km'
import { parseKm } from '@/lib/poolwagens/car-input'
import { formatPeriod } from '@/lib/poolwagens/time'
import type { PoolReservation } from '@/lib/poolwagens/types'

// De aankomst van de vorige rit is niet geregistreerd en houdt deze rit
// tegen. Staat de wagen er, dan sluit de volgende bestuurder die rit af met
// de kilometerstand op de teller (0100).

export default function ClosePreviousTrip({ reservationId, previous, carName, onClosed }: {
  reservationId: string
  previous: PoolReservation
  carName: string
  onClosed: () => void
}) {
  const [kmValue, setKmValue] = useState('')
  const [returned, setReturned] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const kmProblem = kmValue !== '' && previous.departure_km !== null ? arrivalKmError(previous.departure_km, parseKm(kmValue)) : null
  // Zonder account (stagiair): wie reserveerde, is het aanspreekpunt.
  const contact = previous.user_id === null && previous.created_by_name && previous.created_by_name !== previous.person_name
    ? `${previous.person_name} (gereserveerd door ${previous.created_by_name})`
    : previous.person_name

  async function close() {
    setBusy(true)
    setError('')
    try {
      await send(`/api/poolwagens/reservations/${reservationId}/close-previous`, 'POST', { previous_id: previous.id, km: kmValue, returned })
      onClosed()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <section aria-label="Vorige rit afsluiten" className="rounded-xl border border-amber-800/60 bg-amber-950/20 p-3 space-y-3">
      <div className="flex items-start gap-2 text-sm text-amber-200">
        <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />
        <div className="space-y-1">
          <p>De aankomst van de vorige rit is niet geregistreerd: {contact}, {formatPeriod(previous.start_at, previous.end_at)}. Daarom kan jouw rit nog niet starten.</p>
          <p><strong>Sluit die rit alleen af als de wagen effectief terug is.</strong> Niet zeker? Contacteer eerst {contact}.</p>
        </div>
      </div>
      <div>
        <label className={labelCls} htmlFor="close-previous-km">Kilometerstand op de teller, vóór jouw rit</label>
        <input id="close-previous-km" className={inputCls} inputMode="numeric" value={kmValue} disabled={busy}
          onChange={e => { setKmValue(e.target.value); setError('') }}
          placeholder={previous.departure_km !== null ? `minstens ${previous.departure_km}` : ''} />
      </div>
      <label className="flex items-start gap-2 min-h-11 md:min-h-0 text-sm text-zinc-200">
        <input type="checkbox" className="mt-0.5" checked={returned} disabled={busy} onChange={e => setReturned(e.target.checked)} />
        <span>Ik heb gecontroleerd dat {carName} effectief terug is.</span>
      </label>
      <ErrorLine>{error || kmProblem}</ErrorLine>
      <button onClick={close} disabled={busy || !returned || !kmValue || !!kmProblem} className={`${buttonCls} text-white`} style={{ backgroundColor: ACCENT }}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Vorige rit afsluiten
      </button>
    </section>
  )
}
