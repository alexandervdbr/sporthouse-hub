import { isAdminUser } from '@/lib/auth-permissions'

type FilesUser = { email?: string | null; app_metadata?: Record<string, unknown> }

// Wie mag klantbestanden verwijderen en terugzetten: admins, accounts zonder
// ingestelde permissies, en wie het recht 'bestanden_verwijderen' heeft.
export function canDeleteFiles(user: FilesUser): boolean {
  const perms = (user.app_metadata?.permissions as { sections?: string[] } | null | undefined) ?? null
  return isAdminUser(user) || perms === null || (perms.sections ?? []).includes('bestanden_verwijderen')
}

// Je eigen uploads mag je altijd verwijderen, ook zonder dat recht.
export function canManageFile(user: FilesUser, uploadedBy: string | null): boolean {
  return canDeleteFiles(user) || (uploadedBy !== null && uploadedBy === user.email)
}
