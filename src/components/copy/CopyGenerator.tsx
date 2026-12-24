'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { createClient } from '@/lib/supabase/client'
import { parseOptions } from '@/lib/copy-options'
import {
  Send, Plus, Trash2, BookOpen, Wand2, Loader2, History, MessageSquarePlus, PenSquare, RotateCcw,
} from 'lucide-react'
import CopyBlock from './CopyBlock'
import CopyChatList, { type CopyChat } from './CopyChatList'
import CopyFeedbackForm from './CopyFeedbackForm'

// ─── Per-client copy types config ─────────────────────────────────────────────
// Add or extend types here per client name.

const CLIENT_COPY_TYPES: Record<string, string[]> = {
  'Unibet Experts': ['Titel + Caption'],
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface Message {
  role: 'user' | 'assistant'
  content: string
}

interface CopyExample {
  id: string
  content: string
  platform: string | null
  copy_type_name: string | null
  created_at: string
}

interface CopyFeedback {
  id: string
  feedback: string
  example: string | null
  created_by: string | null
  created_at: string
}

type Tab = 'generate' | 'examples' | 'feedback'

interface Props {
  clientId: string
  clientName: string
  /** Mag stijlvoorbeelden en vaste feedback beheren. */
  canTeach?: boolean
}

const NOT_SAVED = 'Dit gesprek kon niet bewaard worden. Kopieer wat je nodig hebt voor je de pagina verlaat.'

// ─── Main component ───────────────────────────────────────────────────────────

export default function CopyGenerator({ clientId, clientName, canTeach = false }: Props) {
  const types = CLIENT_COPY_TYPES[clientName] ?? []
  const singleType = types.length === 1 ? types[0] : null

  const [tab, setTab] = useState<Tab>('generate')
  const [selectedType, setSelectedType] = useState<string | null>(singleType)

  // Gesprekken
  const [chats, setChats] = useState<CopyChat[]>([])
  const [chatId, setChatId] = useState<string | null>(null)
  const [showChats, setShowChats] = useState(false)
  const [messages, setMessages] = useState<Message[]>([])
  const [loadingChat, setLoadingChat] = useState(false)
  const [input, setInput] = useState('')
  const [streamingContent, setStreamingContent] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const openedRef = useRef<string | null>(null)
  const chatEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  // Stijlvoorbeelden
  const [examples, setExamples] = useState<CopyExample[]>([])
  const [newExample, setNewExample] = useState('')
  const [loadingExamples, setLoadingExamples] = useState(true)
  const [savingExample, setSavingExample] = useState(false)
  const [exampleError, setExampleError] = useState<string | null>(null)

  // Vaste feedback
  const [feedback, setFeedback] = useState<CopyFeedback[]>([])
  const [feedbackError, setFeedbackError] = useState<string | null>(null)

  // Gesprekken, voorbeelden en feedback waar nu iets mee gebeurt.
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set())
  async function whileBusy(id: string, work: () => Promise<void>) {
    setBusyIds(prev => new Set(prev).add(id))
    try {
      await work()
    } finally {
      setBusyIds(prev => { const next = new Set(prev); next.delete(id); return next })
    }
  }

  const [supabase] = useState(() => createClient())

  const loadChats = useCallback(async () => {
    const { data } = await supabase
      .from('copy_chats')
      .select('id, title, copy_type_name, updated_at')
      .eq('client_id', clientId)
      .order('updated_at', { ascending: false })
      .limit(100)
    setChats((data as CopyChat[]) ?? [])
  }, [supabase, clientId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadChats()
    supabase
      .from('copy_feedback')
      .select('id, feedback, example, created_by, created_at')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .then(({ data }) => setFeedback((data as CopyFeedback[]) ?? []))
  }, [supabase, clientId, loadChats])

  useEffect(() => {
    async function load() {
      setLoadingExamples(true)
      const query = supabase
        .from('copy_examples')
        .select('*')
        .eq('client_id', clientId)
        .order('created_at', { ascending: false })
      const { data } = await (selectedType ? query.eq('copy_type_name', selectedType) : query.is('copy_type_name', null))
      setExamples((data as CopyExample[]) ?? [])
      setLoadingExamples(false)
    }
    load()
  }, [supabase, clientId, selectedType])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingContent])

  // ── Gesprekken ────────────────────────────────────────────
  function newChat() {
    if (isStreaming) return
    openedRef.current = null
    setChatId(null)
    setMessages([])
    setInput('')
    setNotice(null)
    setLoadingChat(false)
    setShowChats(false)
    setTab('generate')
    inputRef.current?.focus()
  }

  async function openChat(chat: CopyChat) {
    if (isStreaming) return
    setShowChats(false)
    setTab('generate')
    if (chat.id === chatId) return
    openedRef.current = chat.id
    setChatId(chat.id)
    setSelectedType(chat.copy_type_name)
    setMessages([])
    setInput('')
    setNotice(null)
    setLoadingChat(true)
    const { data, error } = await supabase
      .from('copy_messages')
      .select('role, content')
      .eq('chat_id', chat.id)
      .order('created_at')
    // Intussen een ander gesprek geopend: dit antwoord hoort daar niet bij.
    if (openedRef.current !== chat.id) return
    setMessages((data as Message[]) ?? [])
    if (error) {
      openedRef.current = null
      setChatId(null)
      setNotice('Dit gesprek kon niet geladen worden. Probeer het opnieuw.')
    }
    setLoadingChat(false)
  }

  async function renameChat(chat: CopyChat, title: string) {
    const show = (name: string) => setChats(prev => prev.map(c => (c.id === chat.id ? { ...c, title: name } : c)))
    show(title)
    await whileBusy(chat.id, async () => {
      const { data, error } = await supabase.from('copy_chats').update({ title }).eq('id', chat.id).select('id')
      if (!error && data?.length) return
      show(chat.title)
      alert('De naam kon niet bewaard worden.')
    })
  }

  async function deleteChat(chat: CopyChat) {
    if (!confirm(`"${chat.title}" verwijderen? Dat kan niet ongedaan gemaakt worden.`)) return
    await whileBusy(chat.id, async () => {
      const { data, error } = await supabase.from('copy_chats').delete().eq('id', chat.id).select('id')
      if (error || !data?.length) return alert('Het gesprek kon niet verwijderd worden.')
      setChats(prev => prev.filter(c => c.id !== chat.id))
      // De ref en niet chatId: intussen kan er een ander gesprek open staan.
      if (chat.id === openedRef.current) newChat()
    })
  }

  // ── Genereren ─────────────────────────────────────────────
  async function send() {
    const text = input.trim()
    if (!text || isStreaming || loadingChat) return
    const history: Message[] = [...messages, { role: 'user', content: text }]
    setMessages(history)
    setInput('')
    setNotice(null)
    setIsStreaming(true)

    let id = chatId
    if (!id) {
      const chat = {
        id: crypto.randomUUID(),
        title: text.replace(/\s+/g, ' ').slice(0, 80),
        copy_type_name: selectedType,
        updated_at: new Date().toISOString(),
      }
      const { error } = await supabase.from('copy_chats')
        .insert({ id: chat.id, client_id: clientId, title: chat.title, copy_type_name: chat.copy_type_name })
      if (error) {
        setNotice(NOT_SAVED)
      } else {
        id = chat.id
        openedRef.current = id
        setChatId(id)
        setChats(prev => [chat, ...prev])
      }
    }
    await saveMessage(id, 'user', text)
    await generate(history, id)
  }

  async function saveMessage(id: string | null, role: Message['role'], content: string) {
    if (!id) return
    const { error } = await supabase.from('copy_messages').insert({ chat_id: id, role, content })
    if (error) setNotice(NOT_SAVED)
  }

  async function generate(history: Message[], id: string | null) {
    setIsStreaming(true)
    setStreamingContent('')
    try {
      const res = await fetch('/api/copy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, clientName, messages: history, copyTypeName: selectedType }),
      })
      if (!res.ok || !res.body) throw new Error('API fout')

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let full = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        full += decoder.decode(value, { stream: true })
        setStreamingContent(full)
      }
      setMessages([...history, { role: 'assistant', content: full }])
      await saveMessage(id, 'assistant', full)
      if (id) {
        const updated_at = new Date().toISOString()
        await supabase.from('copy_chats').update({ updated_at }).eq('id', id)
        setChats(prev => {
          const chat = prev.find(c => c.id === id)
          return chat ? [{ ...chat, updated_at }, ...prev.filter(c => c.id !== id)] : prev
        })
      }
    } catch {
      setNotice('Het genereren is mislukt.')
    } finally {
      setStreamingContent('')
      setIsStreaming(false)
    }
  }

  // ── Stijlvoorbeelden en feedback ──────────────────────────
  async function handleSaveExample() {
    if (!newExample.trim()) return
    setSavingExample(true)
    setExampleError(null)
    const { data: { user } } = await supabase.auth.getUser()
    const { data, error } = await supabase.from('copy_examples').insert({
      client_id: clientId,
      content: newExample.trim(),
      platform: null,
      copy_type_name: selectedType || null,
      created_by: user?.email,
    }).select().single()
    if (error || !data) {
      setExampleError('Bewaren mislukt. Je tekst staat er nog; probeer het opnieuw.')
    } else {
      setExamples(prev => [data as CopyExample, ...prev])
      setNewExample('')
    }
    setSavingExample(false)
  }

  async function handleDeleteExample(id: string) {
    setExampleError(null)
    await whileBusy(id, async () => {
      // Met select: zonder recht geeft de database geen fout, maar nul rijen.
      const { data, error } = await supabase.from('copy_examples').delete().eq('id', id).select('id')
      if (error || !data?.length) return setExampleError('Verwijderen mislukt. Probeer het opnieuw.')
      setExamples(prev => prev.filter(e => e.id !== id))
    })
  }

  async function addFeedback(text: string, example?: string): Promise<string | null> {
    try {
      const res = await fetch('/api/copy/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId, feedback: text, example }),
      })
      if (!res.ok) return (await res.text()) || 'Bewaren mislukt.'
      const saved: CopyFeedback = await res.json()
      setFeedback(prev => [saved, ...prev])
      return null
    } catch {
      return 'Bewaren mislukt. Controleer je verbinding.'
    }
  }

  async function deleteFeedback(id: string) {
    setFeedbackError(null)
    await whileBusy(id, async () => {
      const res = await fetch(`/api/copy/feedback?clientId=${clientId}&id=${id}`, { method: 'DELETE' }).catch(() => null)
      if (!res?.ok) return setFeedbackError('Verwijderen mislukt. Probeer het opnieuw.')
      setFeedback(prev => prev.filter(f => f.id !== id))
    })
  }

  const failed = !isStreaming && !loadingChat && messages[messages.length - 1]?.role === 'user'
  const tabs: { id: Tab; label: string; icon: typeof Wand2; count?: number }[] = [
    { id: 'generate', label: 'Genereren', icon: Wand2 },
    { id: 'examples', label: 'Stijlvoorbeelden', icon: BookOpen, count: examples.length },
    { id: 'feedback', label: 'Feedback', icon: MessageSquarePlus, count: feedback.length },
  ]

  return (
    <div className="flex h-full min-h-0">
      <CopyChatList
        chats={chats}
        activeId={chatId}
        disabled={isStreaming}
        busyIds={busyIds}
        open={showChats}
        onClose={() => setShowChats(false)}
        onNew={newChat}
        onSelect={openChat}
        onRename={renameChat}
        onDelete={deleteChat}
      />

      <div className="flex-1 flex flex-col min-h-0 min-w-0">
        <div className="flex-shrink-0 flex items-center gap-2 px-4 sm:px-6 pt-4 flex-wrap">
          <button
            onClick={() => setShowChats(true)}
            className="lg:hidden flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-zinc-500 hover:text-zinc-300 hover:bg-white/5 transition-colors"
          >
            <History size={13} />
            Gesprekken
          </button>
          <div className="flex gap-1 p-1 bg-zinc-900 border border-zinc-800 rounded-xl overflow-x-auto">
            {tabs.map(({ id, label, icon: Icon, count }) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex-shrink-0 whitespace-nowrap ${
                  tab === id ? 'bg-zinc-800 text-sh-grey' : 'text-zinc-500 hover:text-zinc-400'
                }`}
              >
                <Icon size={12} />
                {label}
                {!!count && <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-zinc-700 text-zinc-400 text-[10px]">{count}</span>}
              </button>
            ))}
          </div>
          {types.length > 1 && [null, ...types].map(type => (
            <button
              key={type ?? 'algemeen'}
              onClick={() => { newChat(); setSelectedType(type) }}
              disabled={isStreaming}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                selectedType === type ? 'bg-zinc-800 text-zinc-200 border-zinc-700' : 'text-zinc-500 border-zinc-800 hover:text-zinc-300'
              }`}
            >
              {type ?? 'Algemeen'}
            </button>
          ))}
          {tab === 'generate' && messages.length > 0 && (
            <button
              onClick={newChat}
              disabled={isStreaming}
              className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 border border-zinc-800 hover:border-zinc-700 transition-colors disabled:opacity-40"
            >
              <PenSquare size={12} />
              Nieuwe brief
            </button>
          )}
        </div>

        {/* ── Genereren ─────────────────────────────────────── */}
        {tab === 'generate' && (
          <>
            <div className="flex-1 overflow-y-auto">
              <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 space-y-6">
                {loadingChat && (
                  <div className="flex items-center justify-center gap-2 text-xs text-zinc-600 pt-8">
                    <Loader2 size={13} className="animate-spin" /> Laden...
                  </div>
                )}

                {!loadingChat && messages.length === 0 && (
                  <div className="text-center pt-12 space-y-1">
                    <p className="text-sm font-medium text-zinc-300">Waarover gaat de copy?</p>
                    <p className="text-xs text-zinc-500">Geef je brief hieronder in. Je krijgt 10 opties, en daarna kan je bijsturen.</p>
                  </div>
                )}

                {messages.map((msg, i) => {
                  if (msg.role === 'user') {
                    return (
                      <div key={i} className="flex justify-end">
                        <div className="max-w-[85%] px-4 py-2.5 bg-zinc-800 rounded-2xl rounded-tr-sm text-sm text-sh-grey whitespace-pre-wrap">{msg.content}</div>
                      </div>
                    )
                  }
                  const options = parseOptions(msg.content)
                  return (
                    <div key={i} className="space-y-3">
                      {options.map((opt, j) => (
                        <div key={j}>
                          {options.length > 1 && <p className="text-xs text-zinc-600 mb-1.5">Optie {j + 1}</p>}
                          <CopyBlock content={opt} clientName={clientName} onFeedback={canTeach ? addFeedback : undefined} />
                        </div>
                      ))}
                    </div>
                  )
                })}

                {isStreaming && (
                  <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4" aria-live="polite">
                    {streamingContent
                      ? <p className="text-sm text-sh-grey leading-relaxed whitespace-pre-wrap">{streamingContent}</p>
                      : <p className="text-sm text-zinc-500">Denkt na over je brief…</p>}
                    <Loader2 size={12} className="animate-spin text-zinc-600 mt-2" />
                  </div>
                )}

                {(notice || failed) && (
                  <div className="flex items-center gap-3 flex-wrap px-4 py-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
                    <p className="text-sm text-amber-400">{notice ?? 'Op dit bericht kwam geen antwoord.'}</p>
                    {failed && (
                      <button
                        onClick={() => { setNotice(null); generate(messages, chatId) }}
                        className="flex items-center gap-1.5 text-sm font-medium text-amber-300 hover:text-amber-200 transition-colors"
                      >
                        <RotateCcw size={12} />
                        Opnieuw proberen
                      </button>
                    )}
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>
            </div>

            <div className="flex-shrink-0 px-4 sm:px-6 pb-4 sm:pb-6 pt-3">
              <div className="max-w-3xl mx-auto">
                <div className="flex items-end gap-3 px-4 py-3 rounded-2xl bg-zinc-900 border border-zinc-800 focus-within:border-zinc-700 transition-colors">
                  <textarea
                    ref={inputRef}
                    aria-label="Brief of aanpassing"
                    value={input}
                    onChange={e => setInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() }
                    }}
                    rows={messages.length === 0 ? 4 : 2}
                    placeholder={messages.length === 0
                      ? 'bv. Post over de 3-0 overwinning van Club Brugge tegen Standard. Highlight de hattrick van Jutgla.'
                      : 'bv. Maak optie 2 korter en grappiger'}
                    className="flex-1 bg-transparent text-sm text-sh-grey placeholder:text-zinc-600 focus:outline-none resize-none leading-relaxed"
                  />
                  <button
                    onClick={send}
                    disabled={!input.trim() || isStreaming || loadingChat}
                    aria-label="Verzenden"
                    title="Verzenden"
                    className="flex-shrink-0 w-9 h-9 flex items-center justify-center rounded-lg disabled:opacity-40 transition-colors text-white"
                    style={{ backgroundColor: '#3A913F' }}
                  >
                    {isStreaming ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                  </button>
                </div>
                <p className="text-[11px] text-zinc-600 mt-2 text-center">Enter om te versturen · Shift+Enter voor een nieuwe regel</p>
              </div>
            </div>
          </>
        )}

        {tab !== 'generate' && (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
            {/* ── Examples tab ──────────────────────────────────── */}
            {tab === 'examples' && (
              <div className="space-y-6 max-w-2xl">
                <div>
                  <p className="text-sm text-sh-grey">
                    Stijlvoorbeelden{selectedType ? ` — ${selectedType}` : ''}
                  </p>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    {selectedType
                      ? `Voorbeelden die de AI gebruikt bij het genereren van ${selectedType}.`
                      : 'Algemene stijlvoorbeelden voor de AI.'
                    }
                  </p>
                </div>

                {canTeach && (
                  <div className="space-y-3 p-4 bg-zinc-900 border border-zinc-800 rounded-xl">
                    <p className="text-xs font-medium text-zinc-400">Nieuw voorbeeld toevoegen</p>
                    <textarea
                      value={newExample}
                      onChange={e => setNewExample(e.target.value)}
                      placeholder={`Plak hier een voorbeeld${selectedType ? ` van ${selectedType.toLowerCase()}` : ''} voor ${clientName}...`}
                      rows={4}
                      className="w-full px-3 py-2.5 bg-zinc-950 border border-zinc-800 rounded-lg text-sm text-sh-grey placeholder:text-zinc-600 focus:outline-none focus:border-zinc-700 transition-colors resize-none"
                    />
                    <button
                      onClick={handleSaveExample}
                      disabled={!newExample.trim() || savingExample}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white rounded-lg disabled:opacity-50 transition-colors"
                      style={{ backgroundColor: '#3A913F' }}
                    >
                      {savingExample
                        ? <><Loader2 size={11} className="animate-spin" /> Opslaan...</>
                        : <><Plus size={11} /> Toevoegen</>
                      }
                    </button>
                  </div>
                )}

                {exampleError && <p className="text-sm text-red-400">{exampleError}</p>}

                {loadingExamples ? (
                  <div className="flex items-center gap-2 text-xs text-zinc-600">
                    <Loader2 size={12} className="animate-spin" /> Laden...
                  </div>
                ) : examples.length === 0 ? (
                  <div className="text-center py-10 text-zinc-600">
                    <BookOpen size={24} className="mx-auto mb-2 opacity-30" />
                    <p className="text-sm">Nog geen stijlvoorbeelden</p>
                    <p className="text-xs mt-1">
                      {selectedType ? `Voeg voorbeelden toe voor ${selectedType}.` : `Voeg copy toe zodat de AI de stijl van ${clientName} leert.`}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs text-zinc-600">{examples.length} {examples.length === 1 ? 'voorbeeld' : 'voorbeelden'}</p>
                    {examples.map(ex => (
                      <div key={ex.id} className="group relative p-4 bg-zinc-900 border border-zinc-800 rounded-xl">
                        <p className="text-sm text-zinc-400 leading-relaxed whitespace-pre-wrap pr-8">{ex.content}</p>
                        {canTeach && (
                          <button
                            onClick={() => handleDeleteExample(ex.id)}
                            disabled={busyIds.has(ex.id)}
                            aria-label="Voorbeeld verwijderen"
                            className="tap-target absolute top-3 right-3 p-1.5 rounded-lg bg-zinc-800 sm:opacity-0 sm:group-hover:opacity-100 disabled:!opacity-100 transition-all hover:bg-red-900/40 hover:text-red-400 text-zinc-600"
                          >
                            {busyIds.has(ex.id) ? <Loader2 size={11} role="img" aria-label="Bezig" className="animate-spin" /> : <Trash2 size={11} />}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── Feedback ──────────────────────────────────────── */}
            {tab === 'feedback' && (
              <div className="space-y-6 max-w-2xl">
                <div>
                  <p className="text-sm text-sh-grey">Vaste feedback</p>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Hier houdt de AI altijd rekening mee, in elk gesprek en voor iedereen die copy maakt voor {clientName}.
                  </p>
                </div>

                {canTeach && (
                  <div className="p-4 bg-zinc-900 border border-zinc-800 rounded-xl">
                    <CopyFeedbackForm clientName={clientName} onSave={text => addFeedback(text)} />
                  </div>
                )}
                {feedbackError && <p className="text-sm text-red-400">{feedbackError}</p>}

                {feedback.length === 0 ? (
                  <div className="text-center py-10 text-zinc-600">
                    <MessageSquarePlus size={24} className="mx-auto mb-2 opacity-30" />
                    <p className="text-sm">Nog geen feedback</p>
                    {canTeach && <p className="text-xs mt-1">Klik op Feedback onder een optie, of voeg hierboven iets toe.</p>}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {feedback.map(f => (
                      <div key={f.id} className="flex items-start gap-3 p-4 bg-zinc-900 border border-zinc-800 rounded-xl">
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <p className="text-sm text-zinc-300 leading-relaxed whitespace-pre-wrap">{f.feedback}</p>
                          {f.example && <p className="text-xs text-zinc-500 line-clamp-2">Bij: {f.example}</p>}
                          <p className="text-[11px] text-zinc-600">
                            {f.created_by && `${f.created_by} · `}{new Date(f.created_at).toLocaleDateString('nl-BE')}
                          </p>
                        </div>
                        {canTeach && (
                          <button
                            onClick={() => deleteFeedback(f.id)}
                            disabled={busyIds.has(f.id)}
                            aria-label="Feedback verwijderen"
                            title="Verwijderen"
                            className="flex-shrink-0 p-1.5 rounded-lg text-zinc-600 hover:bg-red-900/40 hover:text-red-400 transition-colors"
                          >
                            {busyIds.has(f.id) ? <Loader2 size={12} role="img" aria-label="Bezig" className="animate-spin" /> : <Trash2 size={12} />}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
