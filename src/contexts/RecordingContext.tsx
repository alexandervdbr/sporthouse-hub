'use client'

import { createContext, useContext, useState, useRef, useCallback, useEffect } from 'react'

const MAX_DURATION = 90 * 60 // 1.5 uur in seconden

// ─── Web Speech API types ─────────────────────────────────────────────────────

interface ISpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList
  resultIndex: number
}
interface ISpeechRecognitionErrorEvent extends Event {
  error: string
}
interface ISpeechRecognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  start(): void
  stop(): void
  onresult: ((e: ISpeechRecognitionEvent) => void) | null
  onerror:  ((e: ISpeechRecognitionErrorEvent) => void) | null
  onend:    (() => void) | null
}

// ─── Types ────────────────────────────────────────────────────────────────────

export type RecordingStage = 'idle' | 'recording' | 'stopped'

interface RecordingContextType {
  stage:            RecordingStage
  duration:         number
  finalTranscript:  string
  interimTranscript: string
  clientId:         string | null
  clientName:       string | null
  error:            string | null
  startRecording:   (clientId: string, clientName: string) => void
  stopRecording:    () => void
  /** Zolang er opgenomen wordt maar nog niets verstaan is: wat er aan de hand is. */
  silence:          string | null
  /** Een transcript van elders gebruiken alsof het hier opgenomen is. */
  loadTranscript:   (clientId: string, clientName: string, text: string) => void
  reset:            () => void
  clearError:       () => void
}

// ─── Context ──────────────────────────────────────────────────────────────────

// Hoelang er niets verstaan mag worden voor we het melden.
const SILENCE_AFTER = 12

function silenceReason(lastError: string): string {
  if (lastError === 'network') return 'Je browser krijgt geen verbinding met de spraakherkenning. Gebruik Google Chrome of Edge; andere browsers ondersteunen dit vaak niet.'
  if (lastError === 'audio-capture') return 'Er is geen microfoon gevonden. Controleer of ze aangesloten is en of geen ander programma ze gebruikt.'
  return 'Er is nog niets verstaan. Controleer of de juiste microfoon gekozen is in je browser.'
}

const RecordingContext = createContext<RecordingContextType | null>(null)

export function useRecording() {
  const ctx = useContext(RecordingContext)
  if (!ctx) throw new Error('useRecording must be used within RecordingProvider')
  return ctx
}

// ─── Provider ─────────────────────────────────────────────────────────────────

export function RecordingProvider({ children }: { children: React.ReactNode }) {
  const [stage,             setStage]             = useState<RecordingStage>('idle')
  const [duration,          setDuration]          = useState(0)
  const [finalTranscript,   setFinalTranscript]   = useState('')
  const [interimTranscript, setInterimTranscript] = useState('')
  const [clientId,          setClientId]          = useState<string | null>(null)
  const [clientName,        setClientName]        = useState<string | null>(null)
  const [error,             setError]             = useState<string | null>(null)
  const [silence,           setSilence]           = useState<string | null>(null)

  const recognitionRef  = useRef<ISpeechRecognition | null>(null)
  const isRecordingRef  = useRef(false)
  const timerRef        = useRef<ReturnType<typeof setInterval> | null>(null)
  const durationRef     = useRef(0)
  const interimRef      = useRef('')
  const heardRef        = useRef(false)
  const lastErrorRef    = useRef('')

  // ── Stop ───────────────────────────────────────────────────────────────────
  const stopRecording = useCallback(() => {
    isRecordingRef.current = false
    if (recognitionRef.current) {
      // Wat nog als voorlopige tekst op het scherm stond, hoort bij het
      // transcript. Daarna niet meer luisteren, anders komt dezelfde zin er bij
      // het afsluiten een tweede keer in.
      recognitionRef.current.onresult = null
      const rest = interimRef.current.trim()
      if (rest) setFinalTranscript(prev => prev + rest + ' ')
      interimRef.current = ''
      try { recognitionRef.current.stop() } catch {}
    }
    recognitionRef.current = null
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null }
    setInterimTranscript('')
    setSilence(null)
    // Nooit stil verdwijnen: zonder tekst is er niets te bewaren, dus zeg waarom.
    if (!heardRef.current) setError(prev => prev ?? `Er is geen transcript. ${silenceReason(lastErrorRef.current)}`)
    setStage('stopped')
  }, [])

  // ── Start ──────────────────────────────────────────────────────────────────
  function startRecording(cid: string, cname: string) {
    // Er is maar één opname tegelijk. Een tweede starten wiste de eerste.
    if (isRecordingRef.current) {
      setError('Er loopt al een opname. Stop die eerst.')
      return
    }
    setError(null)

    type Win = Window & {
      webkitSpeechRecognition?: new () => ISpeechRecognition
      SpeechRecognition?: new () => ISpeechRecognition
    }
    const SR = (window as Win).webkitSpeechRecognition ?? (window as Win).SpeechRecognition
    if (!SR) {
      setError('Web Speech API wordt niet ondersteund. Gebruik Chrome of Edge.')
      return
    }

    setClientId(cid)
    setClientName(cname)
    setFinalTranscript('')
    setInterimTranscript('')
    interimRef.current = ''
    setDuration(0)
    durationRef.current = 0
    heardRef.current = false
    lastErrorRef.current = ''
    setSilence(null)

    const recognition = new SR()
    recognition.continuous     = true
    recognition.interimResults = true
    recognition.lang           = 'nl-BE'

    recognition.onresult = (event: ISpeechRecognitionEvent) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i]
        if (r.isFinal) setFinalTranscript(prev => prev + r[0].transcript + ' ')
        else interim += r[0].transcript
      }
      interimRef.current = interim
      heardRef.current = true
      setSilence(null)
      setInterimTranscript(interim)
    }

    recognition.onerror = (event: ISpeechRecognitionErrorEvent) => {
      // Transient errors — onend will auto-restart, no action needed here.
      // 'aborted'       → page briefly lost focus (notification, phone call, screen lock)
      // 'audio-capture' → audio stream temporarily interrupted
      // 'network'       → brief network hiccup
      // 'no-speech'     → silence, already handled
      const transient = ['no-speech', 'aborted', 'audio-capture', 'network']
      if (transient.includes(event.error)) {
        if (event.error !== 'aborted') lastErrorRef.current = event.error
        return
      }

      // Fatal: user revoked microphone permission — actually stop.
      setError(event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'Je browser mag de microfoon niet gebruiken. Geef toestemming via het icoon naast de adresbalk en probeer opnieuw.'
        : `Microfoon fout: ${event.error}`)
      stopRecording()
    }

    // Auto-restart whenever speech recognition ends (silence, interruption, notification, etc.)
    recognition.onend = () => {
      if (isRecordingRef.current && recognitionRef.current === recognition) {
        // Small delay avoids rapid restart loops after errors
        setTimeout(() => {
          if (isRecordingRef.current && recognitionRef.current === recognition) {
            try { recognition.start() } catch {}
          }
        }, 200)
      }
    }

    recognitionRef.current = recognition
    isRecordingRef.current = true

    try {
      recognition.start()
    } catch {
      isRecordingRef.current = false
      recognitionRef.current = null
      setStage('idle')
      setError('Kon microfoon niet starten. Controleer de toestemming.')
      return
    }

    setStage('recording')

    timerRef.current = setInterval(() => {
      durationRef.current += 1
      setDuration(durationRef.current)
      if (!heardRef.current && durationRef.current >= SILENCE_AFTER) setSilence(silenceReason(lastErrorRef.current))
      // Auto-stop na 1.5 uur
      if (durationRef.current >= MAX_DURATION) {
        stopRecording()
      }
    }, 1000)
  }

  // ── Transcript van elders ──────────────────────────────────────────────────
  function loadTranscript(cid: string, cname: string, text: string) {
    if (isRecordingRef.current) {
      setError('Er loopt al een opname. Stop die eerst.')
      return
    }
    setError(null)
    setClientId(cid)
    setClientName(cname)
    setDuration(0)
    durationRef.current = 0
    setInterimTranscript('')
    setFinalTranscript(text.trim())
    setStage('stopped')
  }

  // ── Reset ──────────────────────────────────────────────────────────────────
  function reset() {
    setStage('idle')
    setFinalTranscript('')
    setInterimTranscript('')
    setDuration(0)
    durationRef.current = 0
    setError(null)
    setClientId(null)
    setClientName(null)
  }

  // ── Tab-visibility: herstart recognition als tab terug actief wordt ─────────
  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === 'visible' && isRecordingRef.current && recognitionRef.current) {
        // Page came back into focus — force a clean restart in case recognition
        // silently died while hidden (e.g. screen lock, notification overlay)
        try { recognitionRef.current.stop() } catch {}
        setTimeout(() => {
          if (isRecordingRef.current && recognitionRef.current) {
            try { recognitionRef.current.start() } catch {}
          }
        }, 400)
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [])

  // ── Warn before closing browser tab ────────────────────────────────────────
  // Ook na het stoppen: zolang het transcript niet bewaard is, staat het nergens
  // anders dan hier.
  const hasUnsavedTranscript = stage === 'stopped' && finalTranscript.trim() !== ''
  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (isRecordingRef.current || hasUnsavedTranscript) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [hasUnsavedTranscript])

  return (
    <RecordingContext.Provider value={{
      stage, duration, finalTranscript, interimTranscript,
      clientId, clientName, error, silence,
      startRecording, stopRecording, loadTranscript, reset,
      clearError: () => setError(null),
    }}>
      {children}
    </RecordingContext.Provider>
  )
}
