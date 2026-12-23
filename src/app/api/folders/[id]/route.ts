import { createClient, createAdminClient } from '@/lib/supabase/server'
import { renameDriveFolder, trashDriveFolder, moveFile, trashAndMoveFile, forgetCachedFolder } from '@/lib/drive-storage'
import { resolveDriveFolderId } from '@/lib/client-files-drive'
import { hasClientAccess } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import { canManageFile } from '@/lib/files-access'
import type { SupabaseClient } from '@supabase/supabase-js'

// Collects a folder's id plus every descendant subfolder id (breadth-first),
// so a delete can account for files anywhere in the subtree being removed.
async function collectFolderIds(admin: SupabaseClient, rootId: string): Promise<string[]> {
  const ids = [rootId]
  let frontier = [rootId]
  while (frontier.length) {
    const { data: children } = await admin.from('file_folders').select('id').in('parent_id', frontier)
    const childIds = (children ?? []).map(c => c.id as string)
    if (!childIds.length) break
    ids.push(...childIds)
    frontier = childIds
  }
  return ids
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const { id } = await params
  const { name } = await req.json()
  if (!name?.trim()) return new Response('name required', { status: 400 })

  const admin = createAdminClient()
  const { data: existing } = await admin.from('file_folders').select('drive_folder_id, client_id').eq('id', id).single()
  if (!existing) return new Response('Not found', { status: 404 })
  if (!hasClientAccess(user, existing.client_id)) return new Response('Forbidden', { status: 403 })
  const off = await clientToolOff(existing.client_id, 'files')
  if (off) return off

  const { data, error } = await admin
    .from('file_folders')
    .update({ name: name.trim() })
    .eq('id', id)
    .select()
    .single()

  if (error) return new Response(error.message, { status: 500 })

  // Best-effort mirror — a folder with no drive_folder_id yet just hasn't
  // had its first upload, so there's nothing in Drive to rename yet.
  if (existing?.drive_folder_id) {
    try { await renameDriveFolder(existing.drive_folder_id, name.trim()) }
    catch (err) { console.error('Drive folder rename error:', err) }
  }

  return Response.json(data)
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const { id } = await params
  // 'delete': files go to the trash (recoverable for 30 days, same as a
  // normal file delete). 'move' (default, for older clients): files are
  // relocated to the parent folder untouched, same as the original behavior.
  const mode = new URL(req.url).searchParams.get('mode') === 'delete' ? 'delete' : 'move'

  const admin = createAdminClient()
  const { data: target } = await admin
    .from('file_folders')
    .select('client_id, parent_id, drive_folder_id')
    .eq('id', id)
    .single()

  if (!target) return new Response('Not found', { status: 404 })
  if (!hasClientAccess(user, target.client_id)) return new Response('Forbidden', { status: 403 })
  const off = await clientToolOff(target.client_id, 'files')
  if (off) return off

  // Relocate every file in this folder (and any nested subfolders about to be
  // cascade-deleted) up to the parent — including the actual Drive files,
  // which would otherwise be destroyed for good by the recursive Drive
  // folder delete below. In 'delete' mode they're also trashed at the same
  // time, so they land in the parent's Prullenbak instead of surviving there
  // untouched.
  const affectedFolderIds = await collectFolderIds(admin, id)
  const { data: affectedFiles, error: affectedError } = await admin
    .from('files')
    .select('id, drive_file_id, uploaded_by, deleted_at')
    .in('folder_id', affectedFolderIds)
  if (affectedError) return new Response('Kon de inhoud van de map niet controleren.', { status: 500 })

  // Dezelfde regel als bij één bestand verwijderen. Zonder deze controle was
  // een map verwijderen een omweg om andermans bestanden weg te gooien.
  if (mode === 'delete') {
    const blocked = (affectedFiles ?? []).filter(f => !f.deleted_at && !canManageFile(user, f.uploaded_by))
    if (blocked.length) {
      return new Response(
        `Je hebt geen toestemming om de inhoud van deze map te verwijderen: ${blocked.length} bestand(en) zijn van iemand anders. Kies "Verplaats inhoud naar boven" om alleen de map weg te halen.`,
        { status: 403 }
      )
    }
  }

  if (affectedFiles?.length) {
    const { data: client } = await admin.from('clients').select('name').eq('id', target.client_id).single()
    if (client) {
      const withDriveId = affectedFiles.filter(f => f.drive_file_id)
      try {
        const parentDriveFolderId = await resolveDriveFolderId(admin, target.client_id, client.name, target.parent_id)
        const results = await Promise.allSettled(
          withDriveId.map(f => mode === 'delete'
            ? trashAndMoveFile(f.drive_file_id!, parentDriveFolderId)
            : moveFile(f.drive_file_id!, parentDriveFolderId))
        )
        // A partial failure here used to go unnoticed — the DB update below
        // ran unconditionally for every affected file regardless of whether
        // its own Drive move actually succeeded, so a transient Drive error
        // on one file meant the database claimed it moved while the real
        // Drive object never did, right before the source folder got
        // trashed out from under it. Abort instead: leave the folder (and
        // every file's real DB state) exactly as it was so this is safe to
        // retry, rather than silently deleting a folder some files never
        // actually left.
        const failed = results
          .map((r, i) => ({ r, file: withDriveId[i] }))
          .filter(({ r }) => r.status === 'rejected')
        if (failed.length) {
          failed.forEach(({ r, file }) => console.error(`Bestand ${file.id} verplaatsen naar bovenliggende map mislukt:`, (r as PromiseRejectedResult).reason))
          return new Response(
            `Map kon niet verwijderd worden: ${failed.length} bestand(en) konden niet naar de bovenliggende map verplaatst worden. Probeer het opnieuw.`,
            { status: 502 }
          )
        }
      } catch (err) {
        console.error('Drive file move-to-parent error:', err)
        return new Response('Map verwijderen mislukt: kon bestanden niet verplaatsen in Drive.', { status: 502 })
      }
    }
    const updatePayload = mode === 'delete'
      ? { folder_id: target.parent_id, deleted_at: new Date().toISOString(), deleted_by: user.email }
      : { folder_id: target.parent_id }
    await admin.from('files').update(updatePayload).in('folder_id', affectedFolderIds)
  }

  // Delete folder — subfolder rows cascade due to ON DELETE CASCADE. Only
  // reached once every file above either had no Drive presence to move, or
  // was confirmed moved — so trashing this folder next can't lose anything.
  const { error } = await admin.from('file_folders').delete().eq('id', id)
  if (error) return new Response(error.message, { status: 500 })

  if (target.drive_folder_id) {
    try { await trashDriveFolder(target.drive_folder_id) }
    catch (err) { console.error('Drive folder delete error:', err) }
    // Drop the name→id mapping as well. Left behind, making a new folder with
    // the same name under the same parent would reuse this trashed one, and
    // everything filed into it would vanish from Drive while still working
    // in the app.
    try { await forgetCachedFolder(target.drive_folder_id) }
    catch (err) { console.error('Drive folder cache cleanup error:', err) }
  }

  return new Response(null, { status: 204 })
}
