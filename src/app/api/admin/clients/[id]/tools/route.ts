import { createAdminClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/access-roles-server'
import { isManageableTool, toOverrides } from '@/lib/client-tools'

// GET — de tools die bij deze klant afwijken van de standaard
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!await requireAdmin()) return new Response('Forbidden', { status: 403 })

  const { id } = await params
  const admin = createAdminClient()
  const { data, error } = await admin.from('client_tools').select('tool_id, enabled').eq('client_id', id)
  if (error) return new Response(error.message, { status: 500 })
  return Response.json(toOverrides(data))
}

// PUT — één tool voor deze klant aan- of uitzetten: { tool, enabled }
export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireAdmin()
  if (!user) return new Response('Forbidden', { status: 403 })

  const { id } = await params
  const body = await req.json().catch(() => null)
  const tool = String(body?.tool ?? '')
  if (!isManageableTool(tool)) return new Response('Onbekende tool', { status: 400 })
  if (typeof body?.enabled !== 'boolean') return new Response('enabled ontbreekt', { status: 400 })

  const admin = createAdminClient()
  const { error } = await admin.from('client_tools').upsert({
    client_id: id,
    tool_id: tool,
    enabled: body.enabled,
    updated_at: new Date().toISOString(),
    updated_by: user.email ?? null,
  })
  if (error) return new Response(error.message, { status: 500 })
  return Response.json({ tool, enabled: body.enabled })
}
