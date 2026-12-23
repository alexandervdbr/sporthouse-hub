'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { FEEDBACK_MAX_LENGTH } from '@/lib/copy-prompt'

interface Props {
  clientName: string
  autoFocus?: boolean
  /** Geeft een foutmelding terug, of null als het bewaard is. */
  onSave: (feedback: string) => Promise<string | null>
}

export default function CopyFeedbackForm({ clientName, autoFocus, onSave }: Props) {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!text.trim() || saving) return
    setSaving(true)
    const failed = await onSave(text.trim())
    setError(failed)
    if (!failed) setText('')
    setSaving(false)
  }

  return (
    <div className="space-y-2">
      <textarea
        autoFocus={autoFocus}
        aria-label="Feedback om te onthouden"
        value={text}
        maxLength={FEEDBACK_MAX_LENGTH}
        onChange={e => setText(e.target.value)}
        rows={2}
        placeholder="bv. Te braaf. Gebruik meer humor en begin nooit met een vraag."
        className="w-full px-3 py-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-sh-grey placeholder:text-zinc-600 focus:outline-none focus:border-zinc-600 transition-colors resize-y"
      />
      <div className="flex items-center gap-3 flex-wrap">
        <button
          onClick={save}
          disabled={!text.trim() || saving}
          className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 transition-colors"
          style={{ backgroundColor: '#3A913F' }}
        >
          {saving && <Loader2 size={11} className="animate-spin" />}
          Altijd onthouden
        </button>
        <p className="text-xs text-zinc-500">Geldt voortaan voor alle copy voor {clientName}.</p>
      </div>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}
