'use client'

import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from 'lucide-react'
import {
  CLIENT_CATEGORIES, DEFAULT_WELCOME, ITEM_LAYOUTS, LIMITS, WELCOME_COLORS, WELCOME_ICONS, moveItem,
  type WelcomeBlock, type WelcomeContent, type WelcomeItem,
} from '@/lib/welcome-page'
import type { ClientSummary } from './WelcomeView'

const field = 'w-full px-3 py-2 text-sm bg-zinc-900 border border-zinc-800 rounded-lg text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500'
const card = 'p-4 sm:p-5 rounded-2xl border border-zinc-800 bg-zinc-950 space-y-4'
const iconBtn = 'p-2 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-zinc-800 transition-colors disabled:opacity-30 disabled:pointer-events-none'
const addBtn = 'flex items-center gap-1.5 px-3 py-2 text-sm text-zinc-300 rounded-lg border border-dashed border-zinc-700 hover:border-zinc-500 transition-colors disabled:opacity-40'

const TYPE_LABELS: Record<WelcomeBlock['type'], string> = {
  tekst: 'Tekst', items: 'Lijst met onderdelen', klanten: 'Klantenoverzicht',
}

function Label({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className="block text-xs text-zinc-500 mb-1">{text}</span>
      {children}
    </label>
  )
}

function Area({ value, onChange, rows = 3 }: { value: string; onChange: (v: string) => void; rows?: number }) {
  return (
    <textarea value={value} onChange={e => onChange(e.target.value)} rows={rows} maxLength={LIMITS.text}
      className={`${field} resize-y leading-relaxed`} />
  )
}

function Select({ value, options, onChange }: {
  value: string; options: Record<string, string>; onChange: (v: string) => void
}) {
  return (
    <select value={value} onChange={e => onChange(e.target.value)} className={field}>
      {Object.entries(options).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
    </select>
  )
}

function RowActions({ name, index, count, onMove, onRemove }: {
  name: string; index: number; count: number; onMove: (by: -1 | 1) => void; onRemove: () => void
}) {
  return (
    <div className="flex flex-shrink-0">
      <button type="button" onClick={() => onMove(-1)} disabled={index === 0} className={iconBtn} aria-label={`${name} omhoog`}><ArrowUp size={15} /></button>
      <button type="button" onClick={() => onMove(1)} disabled={index === count - 1} className={iconBtn} aria-label={`${name} omlaag`}><ArrowDown size={15} /></button>
      <button type="button" onClick={onRemove} className={iconBtn} aria-label={`${name} verwijderen`}><Trash2 size={15} /></button>
    </div>
  )
}

function newBlock(type: WelcomeBlock['type']): WelcomeBlock {
  const base = { id: crypto.randomUUID(), title: '', icon: 'info', color: '#3A913F' } as const
  if (type === 'tekst') return { ...base, type, text: '' }
  if (type === 'klanten') return { ...base, type, category: 'klant' }
  return { ...base, type, layout: 'kaarten', items: [{ id: crypto.randomUUID(), title: '', text: '' }] }
}

function ItemsEditor({ items, onChange }: { items: WelcomeItem[]; onChange: (items: WelcomeItem[]) => void }) {
  const set = (id: string, patch: Partial<WelcomeItem>) =>
    onChange(items.map(i => i.id === id ? { ...i, ...patch } : i))
  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={item.id} className="pl-3 border-l-2 border-zinc-800 space-y-2">
          <div className="flex items-center gap-2">
            <input value={item.title} onChange={e => set(item.id, { title: e.target.value })} maxLength={LIMITS.short}
              placeholder="Titel" aria-label={`Titel van onderdeel ${index + 1}`} className={field} />
            <RowActions name={item.title || `Onderdeel ${index + 1}`} index={index} count={items.length}
              onMove={by => onChange(moveItem(items, index, by))}
              onRemove={() => onChange(items.filter(i => i.id !== item.id))} />
          </div>
          <textarea value={item.text} onChange={e => set(item.id, { text: e.target.value })} rows={2} maxLength={LIMITS.text}
            placeholder="Uitleg" aria-label={`Uitleg bij onderdeel ${index + 1}`} className={`${field} resize-y`} />
        </div>
      ))}
      <button type="button" disabled={items.length >= LIMITS.items} className={addBtn}
        onClick={() => onChange([...items, { id: crypto.randomUUID(), title: '', text: '' }])}>
        <Plus size={14} /> Onderdeel toevoegen
      </button>
    </div>
  )
}

export default function WelcomeEditor({ content, onChange, clients }: {
  content: WelcomeContent
  onChange: (content: WelcomeContent) => void
  clients: ClientSummary[]
}) {
  const { blocks } = content
  const setBlocks = (next: WelcomeBlock[]) => onChange({ ...content, blocks: next })
  const replace = (block: WelcomeBlock) => setBlocks(blocks.map(b => b.id === block.id ? block : b))

  function removeBlock(block: WelcomeBlock) {
    if (window.confirm(`Blok "${block.title || 'zonder titel'}" verwijderen?`)) setBlocks(blocks.filter(b => b.id !== block.id))
  }

  function reset() {
    if (window.confirm('Alles vervangen door de standaardtekst? Dit staat pas online als je bewaart.')) onChange(DEFAULT_WELCOME)
  }

  return (
    <div className="p-4 sm:p-8 max-w-4xl mx-auto space-y-5">
      <p className="text-xs text-zinc-500 leading-relaxed">
        Opmaak in tekstvelden: <code>**vet**</code>, <code>[linktekst](https://…)</code>, en een regel die
        met <code>- </code> begint wordt een opsomming. Een lege regel begint een nieuwe alinea.
      </p>

      <section className={card}>
        <h2 className="text-sm font-semibold text-zinc-100">Bovenaan</h2>
        <Label text="Label boven de titel">
          <input value={content.badge} onChange={e => onChange({ ...content, badge: e.target.value })} maxLength={LIMITS.short} className={field} />
        </Label>
        <Label text="Titel">
          <input value={content.title} onChange={e => onChange({ ...content, title: e.target.value })} maxLength={LIMITS.short} className={field} />
        </Label>
        <Label text="Inleiding"><Area value={content.intro} onChange={intro => onChange({ ...content, intro })} /></Label>
      </section>

      {blocks.map((block, index) => (
        <section key={block.id} className={card}>
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-zinc-500">{TYPE_LABELS[block.type]}</h2>
            <RowActions name={`Blok ${block.title || index + 1}`} index={index} count={blocks.length}
              onMove={by => setBlocks(moveItem(blocks, index, by))} onRemove={() => removeBlock(block)} />
          </div>
          <Label text="Titel">
            <input value={block.title} onChange={e => replace({ ...block, title: e.target.value })} maxLength={LIMITS.short} className={field} />
          </Label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Label text="Icoon">
              <Select value={block.icon} options={WELCOME_ICONS} onChange={v => replace({ ...block, icon: v as WelcomeBlock['icon'] })} />
            </Label>
            <Label text="Kleur">
              <Select value={block.color} options={WELCOME_COLORS} onChange={v => replace({ ...block, color: v as WelcomeBlock['color'] })} />
            </Label>
            {block.type === 'items' && (
              <Label text="Weergave">
                <Select value={block.layout} options={ITEM_LAYOUTS} onChange={v => replace({ ...block, layout: v as typeof block.layout })} />
              </Label>
            )}
            {block.type === 'klanten' && (
              <Label text="Toon">
                <Select value={block.category} options={CLIENT_CATEGORIES} onChange={v => replace({ ...block, category: v as typeof block.category })} />
              </Label>
            )}
          </div>
          {block.type === 'tekst' && (
            <Label text="Tekst"><Area rows={8} value={block.text} onChange={text => replace({ ...block, text })} /></Label>
          )}
          {block.type === 'items' && <ItemsEditor items={block.items} onChange={items => replace({ ...block, items })} />}
          {block.type === 'klanten' && (
            <p className="text-xs text-zinc-500">
              Deze lijst komt automatisch uit Klanten, met het aantal achter de titel
              (nu {clients.filter(c => c.category === block.category).length}). Is ze leeg, dan blijft het blok verborgen.
            </p>
          )}
        </section>
      ))}

      <div className="flex flex-wrap gap-2">
        {(Object.keys(TYPE_LABELS) as WelcomeBlock['type'][]).map(type => (
          <button key={type} type="button" disabled={blocks.length >= LIMITS.blocks} className={addBtn}
            onClick={() => setBlocks([...blocks, newBlock(type)])}>
            <Plus size={14} /> {TYPE_LABELS[type]}
          </button>
        ))}
      </div>

      <section className={card}>
        <h2 className="text-sm font-semibold text-zinc-100">Onderaan</h2>
        <Label text="Afsluiter (leeg = niet tonen)">
          <Area rows={2} value={content.closing} onChange={closing => onChange({ ...content, closing })} />
        </Label>
      </section>

      <button type="button" onClick={reset} className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors">
        <RotateCcw size={12} /> Standaardtekst terugzetten
      </button>
    </div>
  )
}
