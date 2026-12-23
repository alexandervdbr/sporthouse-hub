import { NextRequest, NextResponse } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { hasClientAccess } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import { loadExpertFiles } from '@/lib/expert-files'

export const maxDuration = 300

// Hoeveel bestanden de Expert AI echt gelezen heeft. Leest meteen in wat nog
// ontbreekt, zodat de eerste vraag daar niet op moet wachten.
export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Niet ingelogd.' }, { status: 401 })

  const clientId = new URL(request.url).searchParams.get('clientId')
  if (!clientId) return NextResponse.json({ error: 'Klant ontbreekt.' }, { status: 400 })
  if (!hasClientAccess(user, clientId)) return NextResponse.json({ error: 'Geen toegang tot deze klant.' }, { status: 403 })
  const off = await clientToolOff(clientId, 'expert')
  if (off) return off

  try {
    const { files, readIds } = await loadExpertFiles(createAdminClient(), clientId)
    return NextResponse.json({ total: files.length, read: readIds.size })
  } catch (err) {
    console.error('Bestanden voor Expert lezen mislukt:', err)
    return NextResponse.json({ error: 'Kon de bestanden niet lezen.' }, { status: 500 })
  }
}
