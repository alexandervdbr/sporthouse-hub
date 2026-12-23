import { createClient } from '@/lib/supabase/server'
import { requireClientTool } from '@/lib/client-tools-server'
import { notFound } from 'next/navigation'
import CopyGenerator from '@/components/copy/CopyGenerator'
import { hasSection } from '@/lib/auth-permissions'

interface Props {
  params: Promise<{ id: string }>
}

export default async function CopyPage({ params }: Props) {
  const { id } = await params
  const supabase = await createClient()

  const [{ data: client }, { data: { user } }] = await Promise.all([
    supabase.from('clients').select('id, name, category').eq('id', id).single(),
    supabase.auth.getUser(),
  ])

  if (!client) notFound()
  await requireClientTool(supabase, client, 'copy')

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-shrink-0 px-4 sm:px-8 pt-4 sm:pt-8 pb-6 border-b border-zinc-900">
        <h2 className="text-base font-semibold text-sh-grey mb-1">Copy Generator</h2>
        <p className="text-sm text-zinc-500">
          Genereer social media copy voor {client.name} op basis van jouw brief.
        </p>
      </div>
      <div className="flex-1 min-h-0">
        <CopyGenerator clientId={id} clientName={client.name} canTeach={hasSection(user, 'stijlvoorbeelden')} />
      </div>
    </div>
  )
}
