import { NextResponse } from 'next/server'
import { createAdminClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/access-roles-server'
import { welcomeSchema } from '@/lib/welcome-page-server'

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

// PUT — de welkompagina bewaren. `version` is de versie die deze admin
// opende; heeft een collega intussen bewaard, dan wordt niets overschreven.
export async function PUT(req: Request) {
  const user = await requireAdmin()
  if (!user) return fail('Alleen admins kunnen deze pagina aanpassen.', 403)

  const body = await req.json().catch(() => null)
  const parsed = welcomeSchema.safeParse(body?.content)
  const version = body?.version
  if (!parsed.success || !Number.isInteger(version) || version < 0) {
    return fail('De inhoud is ongeldig. Controleer of elke titel is ingevuld.', 400)
  }

  const row = {
    content: parsed.data,
    version: version + 1,
    updated_at: new Date().toISOString(),
    updated_by: user.email ?? null,
  }
  const table = createAdminClient().from('welcome_page')
  const { data, error } = version === 0
    ? await table.insert({ id: 1, ...row }).select('version')
    : await table.update(row).eq('id', 1).eq('version', version).select('version')

  if (error?.code === '23505' || (!error && !data?.length)) {
    return fail('Een collega heeft de pagina intussen aangepast. Kopieer wat je wil houden en herlaad de pagina.', 409)
  }
  if (error) {
    console.error('Welkompagina bewaren mislukt:', error.message)
    return fail(error.code === 'PGRST205' || error.code === '42P01'
      ? 'Bewaren kan nog niet: migratie 0112 (welkompagina) staat nog niet in de database.'
      : 'Bewaren mislukt. Probeer het opnieuw.', 500)
  }
  return NextResponse.json({ content: parsed.data, version: row.version })
}
