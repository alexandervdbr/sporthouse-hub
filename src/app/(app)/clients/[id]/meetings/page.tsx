import { createClient } from '@/lib/supabase/server'
import { requireClientTool } from '@/lib/client-tools-server'
import { notFound, redirect } from 'next/navigation'
import Link from 'next/link'
import { Meeting } from '@/types/database'
import MeetingList from '@/components/clients/MeetingList'
import { Plus } from 'lucide-react'
import { isAdminUser } from '@/lib/auth-permissions'

interface Props {
  params: Promise<{ id: string }>
}

export default async function ClientMeetingsPage({ params }: Props) {
  const { id } = await params
  const supabase = await createClient()

  const [{ data: client }, { data: { user } }] = await Promise.all([
    supabase.from('clients').select('id, name, category').eq('id', id).single(),
    supabase.auth.getUser(),
  ])

  if (!client) notFound()
  await requireClientTool(supabase, client, 'meetings')

  const isAdmin  = isAdminUser(user)
  const permsObj = user?.app_metadata?.permissions ?? null
  const sections: string[] = permsObj?.sections ?? []
  const canAccess = isAdmin || permsObj === null || sections.includes('vergaderingen')
  if (!canAccess) redirect(`/clients/${id}`)

  const { data: meetings } = await supabase
    .from('meetings')
    .select('*')
    .eq('client_id', id)
    .order('created_at', { ascending: false })

  return (
    <div className="h-full overflow-y-auto">
      <div className="p-4 sm:p-8 max-w-3xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-sh-grey mb-1 truncate">Vergaderingen</h2>
            <p className="text-sm text-zinc-500">
              Opgenomen en samengevatte vergaderingen voor {client.name}.
            </p>
          </div>
          <Link
            href={`/clients/${id}/meetings/new`}
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-lg transition-colors flex-shrink-0"
            style={{ backgroundColor: '#3A913F' }}
          >
            <Plus size={14} />
            Nieuwe opname
          </Link>
        </div>

        <MeetingList
          meetings={(meetings as Meeting[]) || []}
          currentUserEmail={user?.email ?? null}
        />
      </div>
    </div>
  )
}
