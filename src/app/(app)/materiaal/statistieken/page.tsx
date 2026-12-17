import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import MateriaalStats from '@/components/materiaal/MateriaalStats'
import { gearAccess } from '@/lib/gear/access'

export const metadata = { title: 'Materiaal: statistieken — Sporthouse' }

export default async function Page() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  // De zijbalk en de (app)-layout kijken niet naar secties; daarom hier.
  const access = gearAccess(user)
  if (!access.stats) redirect(access.view ? '/materiaal' : '/dashboard')

  return <MateriaalStats />
}
