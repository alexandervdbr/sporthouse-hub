import { createClient } from '@/lib/supabase/server'
import { notFound, redirect } from 'next/navigation'
import Image from 'next/image'
import Link from 'next/link'
import { Client } from '@/types/database'
import { isAdminUser } from '@/lib/auth-permissions'
import { getLogo } from '@/lib/logos'
import FavoriteToggle from '@/components/clients/FavoriteToggle'
import KennisbankButton from '@/components/clients/KennisbankButton'
import LinkPending from '@/components/shared/LinkPending'

interface Props {
  children: React.ReactNode
  params: Promise<{ id: string }>
}

export default async function ClientLayout({ children, params }: Props) {
  const { id } = await params
  const supabase = await createClient()

  const [{ data: client }, { data: { user } }] = await Promise.all([
    supabase.from('clients').select('*').eq('id', id).single(),
    supabase.auth.getUser(),
  ])

  if (!client) notFound()

  // Check client access permissions
  if (user) {
    const perms: { sections: string[]; clients: string[] } | null = user.app_metadata?.permissions ?? null
    const isAdmin = isAdminUser(user)
    if (!isAdmin && perms !== null) {
      const allowedClients: string[] = perms.clients ?? []
      // If a non-empty clients restriction is configured and this client isn't in it, block
      if (allowedClients.length > 0 && !allowedClients.includes(id)) {
        redirect('/dashboard')
      }
    }
  }

  const c = client as Client

  const categoryLabel: Record<string, string> = {
    klant: 'Klant',
    atleet: 'Atleet',
    podcast: 'Friends Of Sports',
    intern: 'Intern',
  }

  const logo = getLogo(c.name, c.logo_url)

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 sm:px-8 py-4 sm:py-5 flex-shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(14,14,14,0.8)', backdropFilter: 'blur(12px)' }}>
        <div className="flex items-center gap-3 sm:gap-4">
          <Link href={`/clients/${id}`} className="flex items-center gap-3 sm:gap-4 group min-w-0 flex-1">
            {logo ? (
              <Image
                src={logo}
                alt={c.name}
                width={40}
                height={40}
                className="rounded-xl object-cover flex-shrink-0 ring-1 ring-zinc-700 group-hover:ring-zinc-500 transition-all"
                style={{ width: 40, height: 40 }}
              />
            ) : (
              <div
                className="w-10 h-10 rounded-xl flex-shrink-0 ring-1 ring-zinc-700 group-hover:ring-zinc-500 transition-all"
                style={{ backgroundColor: c.color ? `${c.color}22` : '#1a1a1a' }}
              >
                <div className="w-full h-full flex items-center justify-center">
                  <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: c.color || '#71717a' }} />
                </div>
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <h1 className="text-[15px] font-semibold text-zinc-100 tracking-tight group-hover:text-white transition-colors truncate">{c.name}</h1>
                <span className="hidden sm:inline text-xs px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 border border-zinc-700 flex-shrink-0">
                  {categoryLabel[c.category] || c.category}
                </span>
                <LinkPending size={14} />
              </div>
              {c.description && (
                <p className="text-sm text-zinc-500 mt-0.5 leading-relaxed truncate">{c.description}</p>
              )}
            </div>
          </Link>
          <KennisbankButton clientId={id} clientName={c.name} />
          <FavoriteToggle clientId={id} clientName={c.name} />
        </div>
      </div>

      <div className="flex-1 overflow-hidden">
        {children}
      </div>
    </div>
  )
}
