'use client'

import { useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import ClientPicker from './ClientPicker'
import { ACCENT, ErrorLine, Modal, buttonCls, inputCls, km, labelCls, secondaryCls, send } from './ui'
import { parseKm } from '@/lib/poolwagens/car-input'
import { arrivalKmError, drivenKm, longTripWarning } from '@/lib/poolwagens/km'
import { brusselsLocalToISO, isoToBrusselsLocal as toLocal, tripTimeError } from '@/lib/poolwagens/time'
import type { ClientRef, PoolReservation } from '@/lib/poolwagens/types'

// Een teruggebrachte rit verbeteren (0102): vertrek, aankomst, beide
// kilometerstanden, klant en notitie. Iedereen met Gebruiken, ook voor de rit
// van een ander. Vanuit de planning (Rit verbeteren) en de historiek.
//
// Een tijdstip gaat alleen mee als je het aanpast: het veld kent alleen
// minuten, en een onaangeroerd tijdstip mag niet verschuiven. Een verbeterde
// km bij aankomst schuift in de database door naar de volgende rit (als die
// de oude stand overnam) en naar de stand van de wagen.
//
// Een rit van meer dan 1000 km krijgt een waarschuwing: zo valt een cijfer te
// veel meteen op. Opslaan kan dan nog altijd.

export default function TripCorrectionDialog({ trip: t, carName, clients, onClose, onSaved }: {
  trip: PoolReservation
  carName: string
  clients: ClientRef[]
  onClose: () => void
  onSaved: () => void
}) {
  const initialDeparted = t.departed_at ? toLocal(t.departed_at) : ''
  const initialArrived = t.arrived_at ? toLocal(t.arrived_at) : ''
  const [departed, setDeparted] = useState(initialDeparted)
  const [arrived, setArrived] = useState(initialArrived)
  const [departureKm, setDepartureKm] = useState(t.departure_km === null ? '' : String(t.departure_km))
  const [arrivalKm, setArrivalKm] = useState(t.arrival_km === null ? '' : String(t.arrival_km))
  const [clientText, setClientText] = useState(t.client_name ?? '')
  const [note, setNote] = useState(t.note ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Elke aanpassing wist de melding van de server: die ging over de vorige invoer.
  const edit = (set: (v: string) => void) => (v: string) => { set(v); setError('') }

  const depKm = parseKm(departureKm)
  const arrKm = parseKm(arrivalKm)
  const departedChanged = departed !== initialDeparted
  const arrivedChanged = arrived !== initialArrived
  const departedISO = departedChanged ? brusselsLocalToISO(departed) : t.departed_at
  const kmProblem = depKm === null ? 'De kilometerstand bij vertrek is een geheel getal vanaf 0.'
    : arrivalKmError(depKm, arrKm)
  const timeProblem = (departedChanged || arrivedChanged)
    ? (departedChanged ? tripTimeError('vertrek', departed, { now: new Date() }) : null)
      ?? tripTimeError('aankomst', arrived, { now: new Date(), departedAt: departedISO })
    : null
  const problem = timeProblem ?? kmProblem
  const warning = problem ? null : longTripWarning(depKm, arrKm)
  const driven = drivenKm(depKm, arrKm)
  const kmChanged = arrKm !== null && arrKm !== t.arrival_km

  const typed = clientText.trim()
  const matched = typed ? clients.find(c => c.name.trim().toLowerCase() === typed.toLowerCase()) ?? null : null

  async function save() {
    setBusy(true)
    setError('')
    try {
      await send(`/api/poolwagens/reservations/${t.id}/trip`, 'PATCH', {
        departed_at: departedChanged ? departed : null,
        arrived_at: arrivedChanged ? arrived : null,
        departure_km: departureKm,
        arrival_km: arrivalKm,
        client_id: matched?.id ?? null,
        client_name: matched ? null : typed || null,
        note,
      })
      onSaved()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title="Rit verbeteren" onClose={onClose} footer={
      <>
        <button onClick={onClose} className={secondaryCls}>Annuleren</button>
        <button data-primary onClick={save} disabled={busy || !!problem}
          className={`${buttonCls} text-white`} style={{ backgroundColor: ACCENT }}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Opslaan
        </button>
      </>
    }>
      <p className="text-xs text-zinc-500">
        <span className="text-zinc-300">{carName}</span> · <span className="text-zinc-300">{t.person_name}</span>
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelCls}>Vertrek</label>
          <input type="datetime-local" className={inputCls} value={departed} onChange={e => edit(setDeparted)(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Km bij vertrek</label>
          <input className={inputCls} inputMode="numeric" value={departureKm} onChange={e => edit(setDepartureKm)(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Aankomst</label>
          <input type="datetime-local" className={inputCls} value={arrived} onChange={e => edit(setArrived)(e.target.value)} />
        </div>
        <div>
          <label className={labelCls}>Km bij aankomst</label>
          <input className={inputCls} inputMode="numeric" value={arrivalKm} onChange={e => edit(setArrivalKm)(e.target.value)} />
        </div>
        {driven !== null && driven >= 0 && (
          <p className="sm:col-span-2 text-xs text-zinc-400">Gereden: <span className="text-zinc-100 font-medium tabular-nums">{km(driven)}</span></p>
        )}
        {warning && <p role="status" className="sm:col-span-2 text-xs text-amber-300">{warning}</p>}
        {kmChanged && (
          <p className="sm:col-span-2 text-xs text-zinc-500">
            Nam de volgende rit met deze wagen de oude stand over, dan krijgt die de nieuwe mee. De stand van de wagen schuift ook mee.
          </p>
        )}
      </div>

      <div>
        <label className={labelCls}>Klant (optioneel)</label>
        <ClientPicker clients={clients} value={clientText} onChange={edit(setClientText)} matched={matched} />
      </div>

      <div>
        <label className={labelCls}>Notitie (optioneel)</label>
        <input className={inputCls} value={note} onChange={e => edit(setNote)(e.target.value)} />
      </div>

      <ErrorLine>{error || problem}</ErrorLine>
    </Modal>
  )
}
