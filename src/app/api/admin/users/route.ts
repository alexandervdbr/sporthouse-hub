import { createAdminClient } from '@/lib/supabase/server'
import { requireAdmin, loadRoles, buildAppMetadata } from '@/lib/access-roles-server'
import { pickTeamClient } from '@/lib/team-client'
import { employmentPatchForAccount } from '@/lib/employment'
import { sendInviteMail } from '@/lib/invite-mail-server'

// GET — list all users
export async function GET() {
  const user = await requireAdmin()
  if (!user) return new Response('Forbidden', { status: 403 })

  const admin = createAdminClient()
  const { data: { users }, error } = await admin.auth.admin.listUsers({ perPage: 1000 })
  if (error) return new Response(error.message, { status: 500 })

  const result = users.map(u => ({
    id:          u.id,
    email:       u.email ?? '',
    full_name:   u.user_metadata?.full_name ?? u.user_metadata?.name ?? '',
    permissions: u.app_metadata?.permissions ?? null,
    access_role: u.app_metadata?.role ?? null,
    role_overrides: u.app_metadata?.role_overrides ?? {},
    expires_at:  u.app_metadata?.expires_at ?? null,
    last_sign_in: u.last_sign_in_at ?? null,
    created_at:  u.created_at,
    confirmed:   !!u.email_confirmed_at,
  }))

  return Response.json(result)
}

// POST — invite new user
export async function POST(req: Request) {
  const caller = await requireAdmin()
  if (!caller) return new Response('Forbidden', { status: 403 })

  // `role` is hier de functie (bv. "Videograaf") voor Team; de toegang zit in
  // access_role. Welke sleutels daaruit volgen rekent de server uit.
  const { email, full_name, phone, role, access_role, overrides, clients, planning_column, expires_at, send_invite } = await req.json()
  if (!email?.trim()) return new Response('E-mailadres is verplicht', { status: 400 })

  const admin = createAdminClient()
  const roles = await loadRoles(admin)
  const chosenRole = roles.find(r => r.id === access_role)
  if (!chosenRole) return new Response('Kies een rol', { status: 400 })
  if (chosenRole.requires_end_date && !expires_at) {
    return new Response(`Een ${chosenRole.label.toLowerCase()} heeft een einddatum nodig`, { status: 400 })
  }
  const appMetadata = buildAppMetadata({}, { access_role, overrides, clients: clients ?? [], planning_column }, roles)
  if (expires_at) appMetadata.expires_at = expires_at

  // Koppelen aan Team. Dit deed vroeger een blinde insert, en dat is hoe er
  // duplicaten ontstonden: iemand twee keer uitnodigen, of uitnodigen van
  // iemand die al handmatig in Team stond, leverde telkens een tweede
  // contactrij op. Die duplicaten lopen door tot in de planning, want het
  // rooster koppelt op naam.
  //
  // Nu eerst zoeken. Over álle interne klanten, niet alleen de eerste — dat
  // is ook waar /api/team/members kijkt, dus een bestaand contact onder een
  // tweede interne klant werd anders alsnog gemist.
  //
  // Dit gebeurt vóór het account aangemaakt wordt: lukt het koppelen niet,
  // dan liever geen account dan een account zonder plek in Team.
  const { data: internClients } = await admin
    .from('clients')
    .select('id, name')
    .eq('category', 'intern')

  const internIds = (internClients ?? []).map((c: { id: string }) => c.id)
  const wanted = email.trim().toLowerCase()

  // In JS vergelijken en niet met ilike: een e-mailadres mag een underscore
  // bevatten, en dat is een jokerteken in ilike — dan matcht "a_b@x.be" ook
  // "axb@x.be". Het gaat om een handvol rijen, dus dit kost niets.
  const { data: existing } = internIds.length > 0
    ? await admin
        .from('contacts')
        .select('id, name, phone, role, email, employment_type, active_until')
        .in('client_id', internIds)
        .not('email', 'is', null)
    : { data: [] }

  const match = (existing ?? []).find(
    (c: { email: string | null }) => c.email?.trim().toLowerCase() === wanted
  )

  // Een nieuw contact komt altijd onder Sporthouse. Vroeger was dat "de eerste
  // interne klant die de database teruggaf", zonder vaste volgorde — met
  // Friends of Sports ernaast kon een nieuwe collega daar belanden.
  let teamClientId: string | null = null
  if (!match) {
    const pick = pickTeamClient(internClients ?? [])
    if (!pick.ok) return new Response(pick.error, { status: 409 })
    teamClientId = pick.id
  }

  // Create pre-approved user (email pre-confirmed so Google OAuth linking works)
  // Role/access fields go in app_metadata — it's server-only, unlike user_metadata
  // which the client can rewrite via supabase.auth.updateUser().
  const { data, error } = await admin.auth.admin.createUser({
    email: email.trim(),
    user_metadata: {
      full_name: full_name?.trim() ?? '',
    },
    app_metadata: appMetadata,
    email_confirm: true,
  })
  if (error) return new Response(error.message, { status: 500 })

  // Een stagiair komt in Team meteen onder "Tijdelijk", met zijn einddatum.
  const employment = (contact: { employment_type?: string | null; active_until?: string | null } | null) =>
    employmentPatchForAccount(contact, { requiresEndDate: !!chosenRole.requires_end_date, expiresAt: expires_at })

  if (match) {
    // Aanvullen, niet overschrijven: wat al ingevuld staat is vaker juist
    // dan wat er toevallig in dit uitnodigingsformulier stond.
    const patch: Record<string, string> = { ...employment(match) }
    if (full_name?.trim() && !match.name?.trim()) patch.name = full_name.trim()
    if (phone?.trim() && !match.phone?.trim()) patch.phone = phone.trim()
    if (role?.trim() && !match.role?.trim()) patch.role = role.trim()
    if (Object.keys(patch).length > 0) {
      await admin.from('contacts').update(patch).eq('id', match.id)
    }
  } else {
    await admin.from('contacts').insert({
      client_id: teamClientId,
      name:      (full_name?.trim() || email.trim()),
      email:     email.trim(),
      phone:     phone?.trim() || null,
      role:      role?.trim() || null,
      ...employment(null),
    })
  }

  // De welkomstmail. Lukt die niet, dan blijft het account gewoon bestaan:
  // het scherm toont waarom, en "Opnieuw sturen" kan later.
  const mail = send_invite ? await sendInviteMail(data.user, new URL(req.url).origin) : null

  return Response.json({ id: data.user.id, email: data.user.email, mail })
}
