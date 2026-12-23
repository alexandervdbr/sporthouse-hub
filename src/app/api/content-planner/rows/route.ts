import { createClient, createAdminClient } from '@/lib/supabase/server'
import { hasClientAccess } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import { PLANNER_FIELDS, type PlannerEdit, type SharedRow } from '@/lib/planner-rows'

// De gedeelde planning. GET geeft ze, PUT verwerkt wijzigingen en geeft de
// nieuwe stand terug, zodat elk scherm bij elke bewaring meteen bij is. Geen
// timer: dat zou per openstaand tabblad blijven kosten.

type Admin = ReturnType<typeof createAdminClient>

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const DATE = /^\d{4}-\d{2}-\d{2}$/
const MAX_ROWS = 500
const COLUMNS: Record<string, string> = { date: 'post_date', title: 'title', designer: 'designer', notes: 'notes' }

async function allowed(clientId: unknown): Promise<{ email: string } | Response> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })
  if (typeof clientId !== 'string' || !clientId) return new Response('clientId required', { status: 400 })
  if (!hasClientAccess(user, clientId)) return new Response('Forbidden', { status: 403 })
  return (await clientToolOff(clientId, 'content-planner')) ?? { email: user.email ?? '' }
}

async function planning(admin: Admin, clientId: string): Promise<Response> {
  const { data, error } = await admin
    .from('content_planner_rows')
    .select('id, post_date, title, designer, notes, pushed_pm, pushed_designer')
    .eq('client_id', clientId)
    .order('created_at')
    .order('id')
  if (error) {
    // Migratie 0112 nog niet gedraaid: het scherm bewaart dan in de browser.
    if (error.code === '42P01' || error.code === 'PGRST205') return Response.json({ shared: false, rows: [] })
    console.error('Planning lezen mislukt:', error)
    return new Response('Planning lezen mislukt', { status: 500 })
  }
  const rows: SharedRow[] = (data ?? []).map(r => ({
    id: r.id,
    date: r.post_date ?? '',
    title: r.title,
    designer: r.designer,
    notes: r.notes,
    pushed: { pm: r.pushed_pm, designer: r.pushed_designer },
  }))
  return Response.json({ shared: true, rows })
}

// Alleen bekende velden met een geldige waarde; de rest blijft zoals het was.
function toColumns(edit: PlannerEdit): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const field of PLANNER_FIELDS) {
    const value = edit[field]
    if (typeof value !== 'string') continue
    if (field === 'date' && value && !DATE.test(value)) continue
    out[COLUMNS[field]] = field === 'date' ? value || null : value
  }
  return out
}

export async function GET(req: Request) {
  const clientId = new URL(req.url).searchParams.get('clientId')
  const who = await allowed(clientId)
  if (who instanceof Response) return who
  return planning(createAdminClient(), clientId!)
}

export async function PUT(req: Request) {
  const body = await req.json().catch(() => null) as {
    clientId: string
    created?: SharedRow[]
    edits?: Record<string, PlannerEdit>
    deleted?: string[]
  } | null
  const who = await allowed(body?.clientId)
  if (who instanceof Response) return who

  const { clientId, created = [], edits = {}, deleted = [] } = body!
  const changes = Object.entries(edits)
  if (!Array.isArray(created) || !Array.isArray(deleted) || created.length + changes.length + deleted.length > MAX_ROWS
    || ![...created.map(r => r?.id), ...changes.map(([id]) => id), ...deleted].every(id => UUID.test(id))) {
    return new Response('Bad request', { status: 400 })
  }

  const admin = createAdminClient()
  const now = Date.now()
  const stamp = { updated_at: new Date(now).toISOString(), updated_by: who.email }
  const errors: unknown[] = []

  if (created.length > 0) {
    // Dubbele id's overslaan: na een weggevallen antwoord komt dezelfde post
    // nog eens binnen.
    const { error } = await admin.from('content_planner_rows').upsert(created.map((r, i) => ({
      id: r.id,
      client_id: clientId,
      post_date: null, title: '', designer: '', notes: '',
      ...toColumns(r),
      pushed_pm: r.pushed?.pm === true,
      pushed_designer: r.pushed?.designer === true,
      // Een milliseconde verschil, zodat iedereen dezelfde volgorde ziet.
      created_at: new Date(now + i).toISOString(),
      ...stamp,
    })), { onConflict: 'id', ignoreDuplicates: true })
    if (error) errors.push(error)
  }

  for (const [id, edit] of changes) {
    const columns = toColumns(edit)
    if (Object.keys(columns).length === 0) continue
    // Zelfde regel als plannerPushedAfterEdit: een andere titel of datum is een
    // andere post, een andere designer raakt alleen de taak van de designer.
    const again = 'title' in columns || 'post_date' in columns
      ? { pushed_pm: false, pushed_designer: false }
      : 'designer' in columns ? { pushed_designer: false } : {}
    const { error } = await admin.from('content_planner_rows')
      .update({ ...columns, ...again, ...stamp }).eq('id', id).eq('client_id', clientId)
    if (error) errors.push(error)
  }

  if (deleted.length > 0) {
    const { error } = await admin.from('content_planner_rows').delete().eq('client_id', clientId).in('id', deleted)
    if (error) errors.push(error)
  }

  if (errors.length > 0) {
    console.error('Planning bewaren mislukt:', errors)
    return new Response('Planning bewaren mislukt', { status: 500 })
  }
  return planning(admin, clientId)
}
