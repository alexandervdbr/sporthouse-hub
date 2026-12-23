import Image from 'next/image'
import ReactMarkdown from 'react-markdown'
import {
  Sparkles, Users, Building2, Mic2, Dumbbell, Wrench, Clock, MessageCircle, BookOpen,
  CalendarDays, MapPin, Camera, Car, Coffee, Star, Info,
} from 'lucide-react'
import { Client } from '@/types/database'
import { getLogo } from '@/lib/logos'
import type { WelcomeBlock, WelcomeContent, WelcomeIcon, WelcomeItem, ItemLayout } from '@/lib/welcome-page'

// De welkompagina zoals een stagiair ze ziet. Ook het voorbeeld in de editor.

export type ClientSummary = Pick<Client, 'id' | 'name' | 'logo_url' | 'color' | 'category'>

const ICONS: Record<WelcomeIcon, React.ElementType> = {
  boek: BookOpen, halter: Dumbbell, gebouw: Building2, mensen: Users, microfoon: Mic2,
  sleutel: Wrench, klok: Clock, bericht: MessageCircle, kalender: CalendarDays, locatie: MapPin,
  camera: Camera, auto: Car, koffie: Coffee, ster: Star, info: Info,
}

// Vet, cursief, links en opsommingen; al de rest wordt gewone tekst. Een
// enkele enter blijft een nieuwe regel.
function RichText({ children }: { children: string }) {
  return (
    <div className="space-y-3">
      <ReactMarkdown
        allowedElements={['p', 'strong', 'em', 'a', 'ul', 'ol', 'li', 'br']}
        unwrapDisallowed
        components={{
          p: ({ children }) => <p className="whitespace-pre-line">{children}</p>,
          strong: ({ children }) => <strong className="text-zinc-200 font-medium">{children}</strong>,
          ul: ({ children }) => <ul className="list-disc pl-5 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 space-y-1">{children}</ol>,
          a: ({ href, children }) => (
            <a href={href} target="_blank" rel="noopener noreferrer"
              className="text-zinc-200 underline underline-offset-2 hover:text-white break-words">{children}</a>
          ),
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  )
}

// Bewust geen link: niet iedereen heeft toegang tot elke klant.
function ClientPill({ client }: { client: ClientSummary }) {
  const logo = getLogo(client.name, client.logo_url)
  const color = client.color || '#52525b'
  return (
    <div
      className="flex items-center gap-2.5 px-3 py-2 rounded-xl overflow-hidden relative"
      style={{
        background: 'rgba(24,24,24,0.97)',
        border: '1px solid rgba(255,255,255,0.09)',
      }}
    >
      <div
        className="absolute left-0 top-[20%] bottom-[20%] w-[2px] rounded-full opacity-60"
        style={{ backgroundColor: color }}
      />
      {logo ? (
        <Image src={logo} alt={client.name} width={18} height={18}
          className="rounded object-cover flex-shrink-0 relative" style={{ width: 18, height: 18 }} />
      ) : (
        <div className="w-[18px] h-[18px] rounded flex-shrink-0 relative"
          style={{ backgroundColor: `${color}20`, border: `1px solid ${color}30` }} />
      )}
      <span className="relative text-sm text-zinc-300 truncate">{client.name}</span>
    </div>
  )
}

function Items({ items, layout }: { items: WelcomeItem[]; layout: ItemLayout }) {
  if (layout === 'kaarten') return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
      {items.map(item => (
        <div key={item.id} className="p-3.5 rounded-xl"
          style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
          <p className="font-medium text-zinc-200 mb-1">{item.title}</p>
          <div className="text-zinc-500 text-xs leading-relaxed"><RichText>{item.text}</RichText></div>
        </div>
      ))}
    </div>
  )
  if (layout === 'lijst') return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
      {items.map(item => (
        <div key={item.id} className="flex items-start gap-3 p-3 rounded-xl"
          style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
          <div className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: '#3A913F' }} />
          <div className="min-w-0">
            <p className="text-sm font-medium text-zinc-200">{item.title}</p>
            <div className="text-xs text-zinc-500 mt-0.5"><RichText>{item.text}</RichText></div>
          </div>
        </div>
      ))}
    </div>
  )
  return (
    <div className="space-y-4 text-sm text-zinc-400 leading-relaxed">
      {items.map(item => (
        <div key={item.id}>
          <p className="text-zinc-200 font-medium mb-1">{item.title}</p>
          <RichText>{item.text}</RichText>
        </div>
      ))}
    </div>
  )
}

function Block({ block, clients }: { block: WelcomeBlock; clients: ClientSummary[] }) {
  const Icon = ICONS[block.icon]
  const list = block.type === 'klanten' ? clients.filter(c => c.category === block.category) : []
  if (block.type === 'klanten' && list.length === 0) return null

  return (
    <div className="relative rounded-2xl p-6 overflow-hidden"
      style={{ background: 'rgba(22,22,22,0.98)', border: '1px solid rgba(255,255,255,0.09)' }}>
      <div className="absolute top-0 left-[10%] right-[10%] h-px pointer-events-none"
        style={{ background: `linear-gradient(90deg, transparent, ${block.color}4d, transparent)` }} />
      <div className="flex items-center gap-3 mb-5">
        <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
          style={{ backgroundColor: `${block.color}15`, border: `1px solid ${block.color}25` }}>
          <Icon size={15} style={{ color: block.color }} />
        </div>
        <h2 className="text-base font-semibold text-zinc-100">
          {block.title}{block.type === 'klanten' && ` (${list.length})`}
        </h2>
      </div>
      {block.type === 'tekst' && (
        <div className="text-sm text-zinc-400 leading-relaxed"><RichText>{block.text}</RichText></div>
      )}
      {block.type === 'items' && <Items items={block.items} layout={block.layout} />}
      {block.type === 'klanten' && (
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {list.map(c => <ClientPill key={c.id} client={c} />)}
        </div>
      )}
    </div>
  )
}

export default function WelcomeView({ content, clients }: { content: WelcomeContent; clients: ClientSummary[] }) {
  return (
    <div className="p-4 sm:p-8 max-w-4xl mx-auto">
      <div className="mb-12">
        {content.badge && (
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-5 text-xs font-medium"
            style={{ backgroundColor: '#3A913F18', border: '1px solid #3A913F30', color: '#3A913F' }}>
            <Sparkles size={12} />
            {content.badge}
          </div>
        )}
        <h1 className="text-4xl font-bold tracking-tight mb-3"
          style={{
            fontFamily: 'var(--font-kurdis)',
            background: 'linear-gradient(180deg, #ffffff 30%, #6b7280 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
          }}>
          {content.title}
        </h1>
        <div className="text-zinc-400 text-base leading-relaxed max-w-xl"><RichText>{content.intro}</RichText></div>
      </div>

      <div className="space-y-6">
        {content.blocks.map(b => <Block key={b.id} block={b} clients={clients} />)}

        {content.closing && (
          <div className="flex items-center gap-3 p-5 rounded-2xl"
            style={{ background: 'linear-gradient(135deg, #3A913F12 0%, transparent 100%)', border: '1px solid #3A913F25' }}>
            <MessageCircle size={18} style={{ color: '#3A913F' }} className="flex-shrink-0" />
            <div className="text-sm text-zinc-400 min-w-0"><RichText>{content.closing}</RichText></div>
          </div>
        )}
      </div>
    </div>
  )
}
