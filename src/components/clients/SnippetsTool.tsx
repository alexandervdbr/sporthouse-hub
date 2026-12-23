'use client'

import { useEffect, useState } from 'react'
import type { Snippet, SnippetRun } from '@/lib/snippets'
import { Scissors, Copy, Check, Loader2, RefreshCw, Trash2, AlertCircle } from 'lucide-react'

const TOON_COLORS: Record<string, string> = {
  grappig:       '#d97706',
  confronterend: '#dc2626',
  emotioneel:    '#7c3aed',
  verrassend:    '#0284c7',
  inspirerend:   '#3A913F',
  controversieel:'#db2777',
}

const PLATFORM_ICONS: Record<string, React.ReactNode> = {
  'Instagram Reels': <span className="text-[10px] font-bold">IG</span>,
  'TikTok':          <span className="text-[10px] font-bold">TK</span>,
  'YouTube Shorts':  <span className="text-[10px] font-bold">YT</span>,
}

function SnippetCard({ snippet, index }: { snippet: Snippet; index: number }) {
  const [copied, setCopied] = useState(false)
  const color = TOON_COLORS[snippet.toon.toLowerCase()] ?? '#666663'

  async function handleCopy() {
    await navigator.clipboard.writeText(snippet.quote)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div className="bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden hover:border-zinc-700 transition-colors">
      {/* Top bar with number + toon */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-zinc-800">
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-mono text-zinc-600">#{index + 1}</span>
          {snippet.toon && <span
            className="text-xs px-2 py-0.5 rounded-full font-medium capitalize"
            style={{ backgroundColor: `${color}20`, color }}
          >
            {snippet.toon}
          </span>}
        </div>
        <div className="flex items-center gap-1.5">
          {snippet.platform.map(p => (
            <span
              key={p}
              className="flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400"
            >
              {PLATFORM_ICONS[p] ?? null}
              {p}
            </span>
          ))}
        </div>
      </div>

      {/* Quote */}
      <div className="px-4 py-4">
        <blockquote
          className="text-sm text-sh-grey leading-relaxed"
          style={{ borderLeft: `3px solid ${color}`, paddingLeft: '12px' }}
        >
          &ldquo;{snippet.quote}&rdquo;
        </blockquote>
        {snippet.letterlijk === false && (
          <p className="flex items-start gap-1.5 mt-3 text-xs text-amber-400">
            <AlertCircle size={12} className="flex-shrink-0 mt-0.5" />
            Staat niet woord voor woord in het transcript. Controleer deze quote voor je ze gebruikt.
          </p>
        )}
      </div>

      {/* Reden + copy */}
      <div className="flex items-start justify-between gap-3 px-4 pb-4">
        <p className="text-xs text-zinc-500 leading-relaxed flex-1">{snippet.reden}</p>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-zinc-500 hover:text-sh-grey bg-zinc-800 border border-zinc-700 rounded-lg transition-colors flex-shrink-0"
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          {copied ? 'Gekopieerd' : 'Kopieer'}
        </button>
      </div>
    </div>
  )
}

export default function SnippetsTool({ clientId, podcastName }: { clientId: string; podcastName: string }) {
  const [transcript, setTranscript] = useState('')
  const [snippets, setSnippets] = useState<Snippet[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notSaved, setNotSaved] = useState(false)
  const [title, setTitle] = useState('')
  const [history, setHistory] = useState<{ runs: SnippetRun[]; me?: string; admin?: boolean }>({ runs: [] })
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/snippets?clientId=${clientId}`)
      .then(r => { if (!r.ok) throw new Error(); return r.json() })
      .then(setHistory)
      .catch(() => setHistoryError('De bewaarde snippets konden niet geladen worden.'))
  }, [clientId])

  function openRun(run: SnippetRun) {
    setOpenId(run.id)
    setSnippets(run.snippets)
    setError(null)
    setNotSaved(false)
  }

  async function deleteRun(run: SnippetRun) {
    if (!confirm(`"${run.title}" verwijderen?`)) return
    setHistoryError(null)
    const res = await fetch(`/api/snippets?clientId=${clientId}&id=${run.id}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) return setHistoryError('Verwijderen mislukt. Probeer het opnieuw.')
    setHistory(prev => ({ ...prev, runs: prev.runs.filter(r => r.id !== run.id) }))
    if (openId === run.id) { setOpenId(null); setSnippets([]) }
  }

  async function handleGenerate() {
    if (!transcript.trim()) return
    setLoading(true)
    setError(null)
    setSnippets([])
    setOpenId(null)
    setNotSaved(false)

    try {
      const res = await fetch('/api/snippets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, transcript, podcastName, title }),
      })
      // Bij een time-out of een te groot transcript is het antwoord geen JSON.
      const data = await res.json().catch(() => null)
      if (!res.ok || !data) {
        setError(data?.error ?? (res.status === 413 ? 'Het transcript is te lang.' : 'Het zoeken is mislukt. Probeer het opnieuw.'))
      } else {
        setSnippets(data.snippets)
        setNotSaved(!data.run)
        if (data.run) {
          setOpenId(data.run.id)
          setHistory(prev => ({ ...prev, me: prev.me ?? data.run.created_by, runs: [data.run, ...prev.runs] }))
        }
      }
    } catch {
      setError('Geen verbinding. Probeer het opnieuw.')
    }

    setLoading(false)
  }

  return (
    <div className="space-y-6">
      {/* Input */}
      <div className="space-y-3">
        <div>
          <label htmlFor="snippets-titel" className="block text-xs text-zinc-500 mb-1.5">Aflevering (optioneel)</label>
          <input
            id="snippets-titel"
            value={title}
            onChange={e => setTitle(e.target.value)}
            maxLength={120}
            placeholder="bv. Aflevering 12"
            className="w-full px-3 py-2 bg-zinc-900 border border-zinc-800 rounded-xl text-sm text-sh-grey placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700 transition-colors"
          />
        </div>
        <div>
          <label className="block text-xs text-zinc-500 mb-1.5">
            Transcript of uitgeschreven tekst
          </label>
          <textarea
            value={transcript}
            onChange={e => setTranscript(e.target.value)}
            placeholder="Plak hier het transcript van de aflevering…"
            rows={10}
            className="w-full px-3 py-3 bg-zinc-900 border border-zinc-800 rounded-xl text-sm text-sh-grey placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700 transition-colors resize-none leading-relaxed"
          />
          <p className="text-xs text-zinc-700 mt-1.5">
            {transcript.length > 0 ? `${transcript.split(/\s+/).filter(Boolean).length} woorden` : 'Tip: hoe meer tekst, hoe beter de snippets'}
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={handleGenerate}
            disabled={loading || !transcript.trim()}
            className="flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white rounded-lg transition-colors disabled:opacity-40"
            style={{ backgroundColor: '#3A913F' }}
          >
            {loading
              ? <Loader2 size={14} className="animate-spin" />
              : <Scissors size={14} />
            }
            {loading ? 'Snippets zoeken…' : 'Genereer snippets'}
          </button>

          {snippets.length > 0 && transcript.trim() && (
            <button
              onClick={handleGenerate}
              disabled={loading}
              className="flex items-center gap-2 px-4 py-2.5 text-sm text-zinc-400 hover:text-sh-grey bg-zinc-900 border border-zinc-800 rounded-lg hover:border-zinc-700 transition-colors"
            >
              <RefreshCw size={13} />
              Opnieuw
            </button>
          )}
        </div>

        {error && (
          <p className="text-sm text-red-400 px-1">{error}</p>
        )}
      </div>

      {/* Results */}
      {loading && (
        <div className="flex flex-col items-center gap-3 py-16">
          <Loader2 size={24} className="animate-spin text-zinc-600" />
          <p className="text-sm text-zinc-500">Claude analyseert het transcript…</p>
        </div>
      )}

      {snippets.length > 0 && !loading && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">
              {snippets.length} mogelijke snippets
            </p>
            {notSaved && <p className="text-xs text-amber-400">Niet bewaard. Kopieer wat je nodig hebt.</p>}
          </div>
          {snippets.map((s, i) => (
            <SnippetCard key={i} snippet={s} index={i} />
          ))}
        </div>
      )}

      {historyError && <p className="text-sm text-red-400">{historyError}</p>}
      {history.runs.length > 0 && !loading && (
        <div className="space-y-2">
          <p className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Eerder gevonden</p>
          {history.runs.map(run => (
            <div key={run.id} className={`flex items-center gap-2 border rounded-xl transition-colors ${
              run.id === openId ? 'border-zinc-600 bg-zinc-900' : 'border-zinc-800 hover:border-zinc-700'
            }`}>
              <button onClick={() => openRun(run)} className="flex-1 min-w-0 text-left px-4 py-3">
                <p className="text-sm text-sh-grey truncate">{run.title}</p>
                <p className="text-xs text-zinc-600 mt-0.5 truncate">
                  {new Date(run.created_at).toLocaleDateString('nl-BE')} · {run.snippets.length} snippets{run.created_by && ` · ${run.created_by}`}
                </p>
              </button>
              {(history.admin || (!!run.created_by && run.created_by === history.me)) && (
                <button
                  onClick={() => deleteRun(run)}
                  aria-label={`${run.title} verwijderen`}
                  title="Verwijderen"
                  className="flex-shrink-0 w-9 h-9 mr-2 flex items-center justify-center rounded-lg text-zinc-600 hover:text-red-400 transition-colors"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
