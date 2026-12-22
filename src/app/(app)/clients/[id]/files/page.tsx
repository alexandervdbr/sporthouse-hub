import { createClient } from '@/lib/supabase/server'
import { requireClientTool } from '@/lib/client-tools-server'
import { notFound } from 'next/navigation'
import FileManager from '@/components/clients/FileManager'
import { isAdminUser } from '@/lib/auth-permissions'

interface Props {
  params: Promise<{ id: string }>
}

export default async function ClientFilesPage({ params }: Props) {
  const { id } = await params
  const supabase = await createClient()

  const { data: client } = await supabase
    .from('clients')
    .select('id, name, category')
    .eq('id', id)
    .single()

  if (!client) notFound()
  await requireClientTool(supabase, client, 'files')

  const { data: { user } } = await supabase.auth.getUser()

  const permsObj = user?.app_metadata?.permissions ?? null
  const sections: string[] = permsObj?.sections ?? []
  const isAdmin = isAdminUser(user)
  const canDeleteFiles = isAdmin || permsObj === null || sections.includes('bestanden_verwijderen')

  return (
    <div className="h-full overflow-y-auto">
      <FileManager
        backend={{
          filesApi: '/api/files',
          foldersApi: '/api/folders',
          scopeKey: 'clientId',
          scopeValue: id,
          rootLabel: 'Bestanden',
        }}
        currentUserEmail={user?.email ?? null}
        isAdmin={isAdmin} canDeleteFiles={canDeleteFiles} />
    </div>
  )
}
