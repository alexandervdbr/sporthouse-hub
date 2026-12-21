import { createAdminClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/access-roles-server'
import { sendInviteMail } from '@/lib/invite-mail-server'

// POST — de uitnodigingsmail opnieuw sturen (Beheer → Gebruikers).
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const caller = await requireAdmin()
  if (!caller) return new Response('Forbidden', { status: 403 })

  const { id } = await params
  const { data, error } = await createAdminClient().auth.admin.getUserById(id)
  if (error || !data.user) return new Response('Gebruiker niet gevonden', { status: 404 })

  const mail = await sendInviteMail(data.user, new URL(req.url).origin)
  return Response.json({ mail })
}
