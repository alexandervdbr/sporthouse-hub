'use client'

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import Link from 'next/link'
import { safeNext } from '@/lib/safe-next'
import { isStaffEmail } from '@/lib/staff-domains'

// Inloggen met een code per mail, voor stagiairs zonder Google-account. Wie
// een code krijgt, beslist de server (src/lib/login-code.ts); dit formulier
// toont daarom altijd dezelfde melding, of het adres nu toegang heeft of niet.
function CodeLogin({ next }: { next: string | null }) {
  const [open,    setOpen]    = useState(false)
  const [step,    setStep]    = useState<'email' | 'code'>('email')
  const [email,   setEmail]   = useState('')
  const [code,    setCode]    = useState('')
  const [busy,    setBusy]    = useState(false)
  const [error,   setError]   = useState<string | null>(null)
  const [notice,  setNotice]  = useState<string | null>(null)

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault()
    const address = email.trim().toLowerCase()
    if (!address.includes('@')) { setError('Vul je e-mailadres in.'); return }
    // Een collega die hier verkeerd belandt: meteen zeggen, geen code
    // aanvragen die toch nooit komt.
    if (isStaffEmail(address)) {
      setError(null)
      setNotice('Met een Sporthouse-adres log je in met Google. Gebruik de knop "Inloggen met Google" hierboven.')
      return
    }
    setBusy(true); setError(null); setNotice(null)
    const { error: err } = await createClient().auth.signInWithOtp({
      email: address,
      options: { shouldCreateUser: false },
    })
    setBusy(false)
    // Alleen "te veel aanvragen" tonen. Elke andere fout (vooral: dit adres
    // heeft geen account) zou verraden welke adressen er wel bestaan.
    if (err?.status === 429) {
      setError('Te veel aanvragen. Wacht een paar minuten en probeer opnieuw.')
      return
    }
    // Een storing (5xx: de mailroute is onbereikbaar) mag je wel zeggen: die
    // krijgt elk adres, dus ze verraadt niets. Anders wacht iemand op een
    // mail die nooit komt.
    if (err?.status && err.status >= 500) {
      setError('Er liep iets mis bij het versturen van de code. Probeer het later opnieuw.')
      return
    }
    setCode(''); setStep('code')
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault()
    const token = code.replace(/\D/g, '')
    if (token.length < 6) { setError('Vul de code uit de mail in.'); return }
    setBusy(true); setError(null)
    const { error: err } = await createClient().auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token,
      type: 'email',
    })
    if (err) {
      setBusy(false)
      setError(err.status === 429
        ? 'Te veel pogingen. Wacht een paar minuten en vraag een nieuwe code aan.'
        : 'Deze code klopt niet of is verlopen.')
      return
    }
    // Volledig herladen, zodat de middleware de nieuwe sessie meteen ziet.
    window.location.assign(safeNext(next) ?? '/dashboard')
  }

  const input = 'w-full px-3 py-2.5 bg-zinc-900 border border-zinc-800 rounded-lg text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors'
  const primary = 'w-full py-2.5 px-4 bg-zinc-800 text-white text-sm font-semibold rounded-lg hover:bg-zinc-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        className="w-full text-center text-xs text-zinc-400 hover:text-white transition-colors">
        Stagiair zonder Google-account? <span className="underline underline-offset-2">Log in met een code</span>
      </button>
    )
  }

  return (
    <div className="pt-4 border-t border-zinc-800 space-y-3">
      {step === 'email' ? (
        <form onSubmit={requestCode} className="space-y-3">
          <label className="block">
            <span className="block text-xs text-zinc-400 mb-1.5">Je e-mailadres</span>
            <input type="email" autoFocus autoComplete="email" inputMode="email" value={email}
              onChange={e => { setEmail(e.target.value); setNotice(null) }} placeholder="naam@school.be" className={input} />
          </label>
          <button type="submit" disabled={busy} className={primary}>
            {busy ? 'Bezig…' : 'Code aanvragen'}
          </button>
        </form>
      ) : (
        <form onSubmit={verify} className="space-y-3">
          <p className="text-xs text-zinc-400 leading-relaxed">
            Als <span className="text-zinc-200">{email.trim()}</span> met een code mag inloggen, krijg je binnen een minuut een mail met een code. Kijk ook bij je spam.
          </p>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Krijg je binnen 2 minuten geen mail? Dan kan dit adres niet met een code inloggen. Log in met Google, of vraag het aan je contactpersoon bij Sporthouse.
          </p>
          <label className="block">
            <span className="block text-xs text-zinc-400 mb-1.5">Code</span>
            <input type="text" autoFocus autoComplete="one-time-code" inputMode="numeric" maxLength={10}
              value={code} onChange={e => setCode(e.target.value)} placeholder="123456"
              className={`${input} tracking-[0.3em] font-mono text-center`} />
          </label>
          <button type="submit" disabled={busy} className={primary}>
            {busy ? 'Bezig…' : 'Inloggen'}
          </button>
          <div className="flex justify-between text-xs">
            <button type="button" onClick={() => { setStep('email'); setError(null) }} className="text-zinc-500 hover:text-white transition-colors">
              Ander adres
            </button>
            <button type="button" onClick={() => requestCode()} disabled={busy} className="text-zinc-500 hover:text-white transition-colors">
              Nieuwe code sturen
            </button>
          </div>
        </form>
      )}
      {notice && <p className="text-xs text-amber-300 leading-relaxed">{notice}</p>}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}

function LoginForm() {
  const [loading, setLoading] = useState(false)
  const searchParams = useSearchParams()

  const errorParam = searchParams.get('error')
  const next = searchParams.get('next')
  const errorMessage =
    errorParam === 'unauthorized' ? 'Dit e-mailadres heeft geen toegang tot het platform. Neem contact op met de beheerder.' :
    errorParam === 'auth'         ? 'Er liep iets mis bij het inloggen. Probeer opnieuw.' :
    null

  async function handleGoogleLogin() {
    setLoading(true)
    const supabase = createClient()
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        // Carried through the sign-in so a shared link lands where it meant
        // to, instead of dumping you on the dashboard to find it again.
        redirectTo: next
          ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`
          : `${window.location.origin}/auth/callback`,
      },
    })
  }

  return (
    <div className="space-y-4">
      {errorMessage && (
        <div className="px-3.5 py-2.5 bg-red-950/50 border border-red-900/50 rounded-lg">
          <p className="text-sm text-red-400">{errorMessage}</p>
        </div>
      )}

      <button
        onClick={handleGoogleLogin}
        disabled={loading}
        className="w-full flex items-center justify-center gap-3 py-2.5 px-4 bg-white text-zinc-950 text-sm font-semibold rounded-lg hover:bg-zinc-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {loading ? (
          <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4l3-3-3-3v4a8 8 0 00-8 8h4z"/>
          </svg>
        ) : (
          <svg className="w-4 h-4" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
            <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"/>
            <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
          </svg>
        )}
        {loading ? 'Bezig met inloggen…' : 'Inloggen met Google'}
      </button>

      <CodeLogin next={next} />
    </div>
  )
}

export default function LoginPage() {
  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <div className="mb-10 text-center">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white mb-4">
            <span className="text-zinc-950 font-black text-xl tracking-tight">SH</span>
          </div>
          <h1 className="text-2xl font-semibold text-white tracking-tight">Sporthouse Hub</h1>
          <p className="mt-1 text-sm text-zinc-400">Intern platform voor SporthouseGroup</p>
        </div>

        <Suspense fallback={
          <button disabled className="w-full flex items-center justify-center gap-3 py-2.5 px-4 bg-white text-zinc-950 text-sm font-semibold rounded-lg opacity-50 cursor-not-allowed">
            Inloggen met Google
          </button>
        }>
          <LoginForm />
        </Suspense>

        <p className="mt-8 text-center text-xs text-zinc-500 leading-relaxed">
          Door in te loggen ga je akkoord met de{' '}
          <Link href="/terms" className="text-zinc-400 hover:text-white underline underline-offset-2">gebruiksvoorwaarden</Link>{' '}
          en het{' '}
          <Link href="/privacy" className="text-zinc-400 hover:text-white underline underline-offset-2">privacybeleid</Link>.
        </p>
      </div>
    </div>
  )
}
