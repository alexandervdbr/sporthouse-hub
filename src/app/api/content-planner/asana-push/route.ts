import { createClient, createAdminClient } from '@/lib/supabase/server'
import { hasClientAccess } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import { asanaResolver, createAsanaTask } from '@/lib/asana'

function fmtDate(dateStr: string) {
  const [y, m, d] = dateStr.split('-')
  return `${d}/${m}/${y}`
}

function buildDescription(date: string, notes?: string) {
  const lines = [
    `DEADLINE: ${fmtDate(date)}`,
    '',
    'Stats:',
    'Titel:',
    'Banner:',
    'Copy:',
    'CTA:',
  ]
  if (notes?.trim()) lines.push('', 'Notities:', notes.trim())
  return lines.join('\n')
}

interface PushRow {
  id?: string
  date: string
  title: string
  designer: string
  notes?: string
  // Wat bij een vorige poging al aangemaakt is; dat wordt overgeslagen.
  pushed?: { pm?: boolean; designer?: boolean }
}

export async function POST(req: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Unauthorized', { status: 401 })

  const { clientId, rows }: { clientId: string; rows: PushRow[] } = await req.json()
  if (!clientId || !Array.isArray(rows) || rows.length === 0) {
    return new Response('Bad request', { status: 400 })
  }
  if (!hasClientAccess(user, clientId)) return new Response('Forbidden', { status: 403 })
  const off = await clientToolOff(clientId, 'content-planner')
  if (off) return off

  const admin = createAdminClient()

  const [{ data: cfg }, { data: members }, { data: client }] = await Promise.all([
    admin.from('content_planner_config').select('asana_project_gid, asana_extra_project_gids, active_pm_email').eq('client_id', clientId).maybeSingle(),
    admin.from('content_planner_members').select('contact_name, contact_email, roles').eq('client_id', clientId),
    admin.from('clients').select('name').eq('id', clientId).single(),
  ])

  if (!cfg?.asana_project_gid) {
    return Response.json({ error: 'Geen Asana Project GID geconfigureerd.' }, { status: 400 })
  }
  // Gebruik actieve PM als die ingesteld is, anders de eerste PM
  const activePmEmail = cfg.active_pm_email
  const pm = activePmEmail
    ? members?.find(m => m.roles.includes('pm') && m.contact_email === activePmEmail)
    : members?.find(m => m.roles.includes('pm'))
  if (!pm) {
    return Response.json({ error: 'Geen (actieve) PM geconfigureerd.' }, { status: 400 })
  }

  const extraGids: string[] = (cfg.asana_extra_project_gids ?? []).map((p: { gid: string }) => p.gid).filter(Boolean)
  const allProjectGids = [cfg.asana_project_gid, ...extraGids]
  const clientPrefix = (client?.name ?? 'CONTENT').split(' ')[0].toUpperCase()

  try {
    // Afwijkende Asana-adressen gaan voor, zie src/lib/asana.ts
    const toGid = await asanaResolver((members ?? []).map(m => m.contact_email))
    if (!toGid) {
      return Response.json({ error: 'Kon gebruikers niet ophalen uit Asana.' }, { status: 502 })
    }

    const results = []

    for (const sent of rows) {
      // De gedeelde planning weet beter dan het scherm van de verzender wat er al
      // in Asana staat: een collega kan net hetzelfde verstuurd hebben. Zonder
      // migratie 0112 of bewaarde rij geldt wat het scherm meestuurt.
      const { data: stored } = sent.id
        ? await admin.from('content_planner_rows').select('pushed_pm, pushed_designer')
          .eq('id', sent.id).eq('client_id', clientId).maybeSingle()
        : { data: null }
      const row: PushRow = stored ? { ...sent, pushed: { pm: stored.pushed_pm, designer: stored.pushed_designer } } : sent
      const designer = members?.find(m => m.roles.includes('designer') && m.contact_name === row.designer)
      const pmGid = toGid(pm.contact_email)
      const designerGid = designer ? toGid(designer.contact_email) : undefined
      const description = buildDescription(row.date, row.notes)

      // POSTEN task — assigned to PM
      let pmResult: { ok: boolean; error?: string }
      if (row.pushed?.pm) {
        pmResult = { ok: true }
      } else if (!pmGid) {
        pmResult = { ok: false, error: `${pm.contact_name} niet gevonden in Asana` }
      } else {
        pmResult = await createAsanaTask({
          name: `POSTEN: ${row.title}`,
          assignee: pmGid,
          due_on: row.date,
          notes: description,
          projects: [cfg.asana_project_gid],
        })
      }

      // CREATIE task — assigned to designer
      let designerResult: { ok: boolean; error?: string }
      if (row.pushed?.designer) {
        designerResult = { ok: true }
      } else if (!designerGid) {
        designerResult = {
          ok: false,
          error: designer ? `${designer.contact_name} niet gevonden in Asana` : 'Geen designer geselecteerd',
        }
      } else {
        designerResult = await createAsanaTask({
          name: `${clientPrefix}: ${row.title}`,
          assignee: designerGid,
          due_on: row.date,
          notes: description,
          projects: allProjectGids,
        })
      }

      if (stored && (pmResult.ok || designerResult.ok)) {
        // Titel en datum erbij: wie de post intussen aanpaste, maakte er een
        // andere van, en die staat nog niet in Asana.
        const { error } = await admin.from('content_planner_rows')
          .update({ pushed_pm: pmResult.ok, pushed_designer: designerResult.ok })
          .eq('id', sent.id!).eq('client_id', clientId).eq('title', row.title).eq('post_date', row.date)
        if (error) console.error('Verstuurde post niet gemarkeerd:', error)
      }

      results.push({ rowTitle: row.title, pm: pmResult, designer: designerResult })

      // Log succesvolle pushes voor de stats tab
      if (pmResult.ok && designerResult.ok) {
        // Stond de post al in Asana en kreeg hij alleen een andere designer, dan
        // is het dezelfde post: aanpassen, niet nog eens tellen.
        if (row.pushed?.pm) {
          const { data: logged } = await admin.from('content_planner_push_log').select('id')
            .eq('client_id', clientId).eq('post_date', row.date).eq('post_title', row.title)
            .order('pushed_at', { ascending: false }).limit(1).maybeSingle()
          if (logged) {
            await admin.from('content_planner_push_log').update({ designer: row.designer ?? '' }).eq('id', logged.id)
            continue
          }
        }
        await admin.from('content_planner_push_log').insert({
          client_id: clientId,
          post_date: row.date,
          post_title: row.title,
          designer: row.designer ?? '',
          pushed_by: user.email ?? '',
        })
      }
    }

    return Response.json({ results })
  } catch (err) {
    console.error('Asana push mislukt:', err)
    return Response.json({ error: 'Kon geen verbinding maken met Asana.' }, { status: 502 })
  }
}
