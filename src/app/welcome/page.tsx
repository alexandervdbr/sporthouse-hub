import { createClient, createAdminClient } from '@/lib/supabase/server'
import { hasOpenSection, isAdminUser } from '@/lib/auth-permissions'
import { redirect } from 'next/navigation'
import { loadWelcome } from '@/lib/welcome-page-server'
import { CATEGORY_KEYS } from '@/lib/welcome-page'
import WelcomeView, { type ClientSummary } from '@/components/welcome/WelcomeView'
import WelcomeAdmin from '@/components/welcome/WelcomeAdmin'

export default async function WelcomePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  // Zelfde voorwaarde als de tegel "Welkom stagiair".
  if (!hasOpenSection(user, 'welkom_stagiair')) redirect('/dashboard')

  // Via de admin-client, want RLS toont alleen klanten waar je toegang toe
  // hebt en dit overzicht is voor iedereen volledig. Daarom enkel deze velden.
  const [{ data, error }, { content, version }] = await Promise.all([
    createAdminClient()
      .from('clients')
      .select('id, name, logo_url, color, category')
      .in('category', CATEGORY_KEYS)
      .order('name'),
    loadWelcome(),
  ])
  if (error) console.error('Klantenoverzicht op /welcome mislukt:', error.message)
  const clients = (data as ClientSummary[] | null) ?? []

  return isAdminUser(user)
    ? <WelcomeAdmin initialContent={content} initialVersion={version} clients={clients} />
    : <WelcomeView content={content} clients={clients} />
}
