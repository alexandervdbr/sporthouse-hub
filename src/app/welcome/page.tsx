import { createClient } from '@/lib/supabase/server'
import Image from 'next/image'
import Link from 'next/link'
import { Client } from '@/types/database'
import { getLogo } from '@/lib/logos'
import {
  Sparkles, Users, Building2, Mic2, Dumbbell,
  Wrench, Clock, MessageCircle, ArrowRight, BookOpen,
} from 'lucide-react'

// ─── Client pill ─────────────────────────────────────────────────────────────

function ClientPill({ client }: { client: Client }) {
  const logo = getLogo(client.name, client.logo_url)
  const color = client.color || '#52525b'
  return (
    <Link
      href={`/clients/${client.id}`}
      className="group flex items-center gap-2.5 px-3 py-2 rounded-xl transition-all duration-200 overflow-hidden relative"
      style={{
        background: 'rgba(24,24,24,0.97)',
        border: '1px solid rgba(255,255,255,0.09)',
      }}
    >
      <div
        className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"
        style={{ background: `radial-gradient(ellipse 80% 80% at 0% 50%, ${color}12 0%, transparent 70%)` }}
      />
      <div
        className="absolute left-0 top-[20%] bottom-[20%] w-[2px] rounded-full opacity-60 group-hover:opacity-100 transition-opacity"
        style={{ backgroundColor: color }}
      />
      {logo ? (
        <Image src={logo} alt={client.name} width={18} height={18}
          className="rounded object-cover flex-shrink-0 relative" style={{ width: 18, height: 18 }} />
      ) : (
        <div className="w-[18px] h-[18px] rounded flex-shrink-0 relative"
          style={{ backgroundColor: `${color}20`, border: `1px solid ${color}30` }} />
      )}
      <span className="relative text-sm text-zinc-300 group-hover:text-white transition-colors truncate">{client.name}</span>
      <ArrowRight size={11} className="ml-auto text-zinc-700 group-hover:text-zinc-400 transition-colors flex-shrink-0 relative" />
    </Link>
  )
}

// ─── Section header ───────────────────────────────────────────────────────────

function SectionHeader({ icon: Icon, title, color }: { icon: React.ElementType; title: string; color: string }) {
  return (
    <div className="flex items-center gap-3 mb-5">
      <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0"
        style={{ backgroundColor: `${color}15`, border: `1px solid ${color}25` }}>
        <Icon size={15} style={{ color }} />
      </div>
      <h2 className="text-base font-semibold text-zinc-100">{title}</h2>
    </div>
  )
}

// ─── Info card ────────────────────────────────────────────────────────────────

function Card({ children, color = 'rgba(255,255,255,0.06)' }: { children: React.ReactNode; color?: string }) {
  return (
    <div className="relative rounded-2xl p-6 overflow-hidden"
      style={{ background: 'rgba(22,22,22,0.98)', border: '1px solid rgba(255,255,255,0.09)' }}>
      <div className="absolute top-0 left-[10%] right-[10%] h-px pointer-events-none"
        style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }} />
      {children}
    </div>
  )
}

// ─── Tool pill ────────────────────────────────────────────────────────────────

function ToolTag({ label, sub }: { label: string; sub: string }) {
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl"
      style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.07)' }}>
      <div className="w-1.5 h-1.5 rounded-full mt-1.5 flex-shrink-0" style={{ backgroundColor: '#3A913F' }} />
      <div>
        <p className="text-sm font-medium text-zinc-200">{label}</p>
        <p className="text-xs text-zinc-500 mt-0.5">{sub}</p>
      </div>
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default async function WelcomePage() {
  const supabase = await createClient()
  const { data: clients } = await supabase.from('clients').select('*').order('name')
  const all = (clients as Client[]) || []

  const klanten  = all.filter(c => c.category === 'klant')
  const atleten  = all.filter(c => c.category === 'atleet')
  const podcasts = all.filter(c => c.category === 'podcast')

  return (
    <div className="p-4 sm:p-8 max-w-4xl mx-auto">

      {/* Hero */}
      <div className="mb-12">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full mb-5 text-xs font-medium"
          style={{ backgroundColor: '#3A913F18', border: '1px solid #3A913F30', color: '#3A913F' }}>
          <Sparkles size={12} />
          Welkom bij Sporthouse
        </div>
        <h1 className="text-4xl font-bold tracking-tight mb-3"
          style={{
            fontFamily: 'var(--font-kurdis)',
            background: 'linear-gradient(180deg, #ffffff 30%, #6b7280 100%)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            backgroundClip: 'text',
          }}>
          Welkom stagiair!
        </h1>
        <p className="text-zinc-400 text-base leading-relaxed max-w-xl">
          Fijn dat je er bent! Hier lees je wie we zijn, voor wie we werken en welke tools je nodig hebt
          om vlot te starten. Neem er rustig je tijd voor.
        </p>
      </div>

      <div className="space-y-6">

        {/* Over Sporthouse */}
        <Card color="rgba(58,145,63,0.3)">
          <SectionHeader icon={BookOpen} title="Over Sporthouse" color="#3A913F" />
          <div className="space-y-3 text-sm text-zinc-400 leading-relaxed">
            <p>
              <span className="text-zinc-200 font-medium">SporthouseGroup</span> is een sportmarketingbureau
              dat merken en sporters samenbrengt. We werken voor grote merken, professionele sportclubs,
              individuele atleten en podcasts.
            </p>
            <p>
              In ons team gaan creativiteit en strategie hand in hand: van content en social media tot
              evenementen, communicatie en branding. Geen dag is hetzelfde.
            </p>
            <p>
              Je zit nu in Sporthouse Hub, ons eigen platform. Hier vind je alles op één plek:
              klantendossiers, planning, materiaal, poolwagens en meer.
            </p>
          </div>
        </Card>

        {/* Wat we doen */}
        <Card>
          <SectionHeader icon={Dumbbell} title="Wat we doen" color="#3b82f6" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            {[
              { title: 'Contentcreatie', desc: 'We maken foto’s, video’s, graphics en social posts die klanten en atleten in beeld brengen.' },
              { title: 'Sportmarketing', desc: 'We bouwen sterke merken rond sport en sporters, met een doordachte strategie en heldere communicatie.' },
              { title: 'Evenementen', desc: 'We bedenken en coördineren sportevenementen en activaties, van het eerste idee tot de dag zelf.' },
              { title: 'Podcast & media', desc: 'We produceren sportpodcasts binnen ons eigen netwerk, Friends of Sports.' },
            ].map(({ title, desc }) => (
              <div key={title} className="p-3.5 rounded-xl"
                style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)' }}>
                <p className="font-medium text-zinc-200 mb-1">{title}</p>
                <p className="text-zinc-500 text-xs leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </Card>

        {/* Klanten */}
        {klanten.length > 0 && (
          <Card>
            <SectionHeader icon={Building2} title={`Onze klanten (${klanten.length})`} color="#3A913F" />
            <p className="text-xs text-zinc-500 mb-4">
              Klik op een klant om het dossier te openen, met bestanden, tools en meer.
            </p>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {klanten.map(c => <ClientPill key={c.id} client={c} />)}
            </div>
          </Card>
        )}

        {/* Atleten */}
        {atleten.length > 0 && (
          <Card>
            <SectionHeader icon={Users} title={`Atleten (${atleten.length})`} color="#3b82f6" />
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {atleten.map(c => <ClientPill key={c.id} client={c} />)}
            </div>
          </Card>
        )}

        {/* Podcasts */}
        {podcasts.length > 0 && (
          <Card>
            <SectionHeader icon={Mic2} title={`Friends of Sports — Podcasts (${podcasts.length})`} color="#a855f7" />
            <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
              {podcasts.map(c => <ClientPill key={c.id} client={c} />)}
            </div>
          </Card>
        )}

        {/* Tools */}
        <Card>
          <SectionHeader icon={Wrench} title="Tools die we gebruiken" color="#f59e0b" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <ToolTag label="Sporthouse Hub" sub="Dit platform: klanten, planning, materiaal, poolwagens en team." />
            <ToolTag label="Asana" sub="Hier plannen we onze taken in. Ook jij krijgt toegang." />
            <ToolTag label="Mijn gedacht!" sub="Onze verzameling Instagram-posts en reels, voor als je inspiratie zoekt. Je vindt ze in de Hub." />
            <ToolTag label="Pré-assist" sub="Hier dien je content en inspiratie in voor de volgende sessie. Ook in de Hub." />
            <ToolTag label="Google Workspace" sub="Mail, Drive, Docs en Sheets voor het dagelijkse werk." />
            <ToolTag label="Google Photos" sub="Onze foto’s, met een snelkoppeling in het menu van de Hub." />
            <ToolTag label="WhatsApp" sub="Voor snel overleg en updates met het team." />
          </div>
        </Card>

        {/* Praktisch */}
        <Card>
          <SectionHeader icon={Clock} title="Praktische info" color="#ec4899" />
          <div className="space-y-4 text-sm text-zinc-400 leading-relaxed">
            <div>
              <p className="text-zinc-200 font-medium mb-1">Werkuren</p>
              <p>We volgen de gewone kantooruren, maar gaan er flexibel mee om. Spreek je uren af met je begeleider.</p>
            </div>
            <div>
              <p className="text-zinc-200 font-medium mb-1">Vragen?</p>
              <p>Blijf er niet mee zitten. Spreek je begeleider aan of stuur een berichtje via WhatsApp.</p>
            </div>
            <div>
              <p className="text-zinc-200 font-medium mb-1">Initiatief</p>
              <p>We houden van mensen die meedenken. Heb je een idee? Kom ermee af, niets is te gek.</p>
            </div>
          </div>
        </Card>

        {/* CTA */}
        <div className="flex items-center gap-3 p-5 rounded-2xl"
          style={{ background: 'linear-gradient(135deg, #3A913F12 0%, transparent 100%)', border: '1px solid #3A913F25' }}>
          <MessageCircle size={18} style={{ color: '#3A913F' }} className="flex-shrink-0" />
          <p className="text-sm text-zinc-400">
            Nog vragen of is iets onduidelijk? Spreek je begeleider aan of stuur een berichtje via WhatsApp.
          </p>
        </div>

      </div>
    </div>
  )
}
