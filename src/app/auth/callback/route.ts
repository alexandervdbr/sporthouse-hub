import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { safeNext } from '@/lib/safe-next'


export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = safeNext(searchParams.get('next'))

  if (!code) {
    return NextResponse.redirect(`${origin}/login?error=auth`)
  }

  const supabase = await createClient()
  const { error: exchError } = await supabase.auth.exchangeCodeForSession(code)

  if (exchError) {
    return NextResponse.redirect(`${origin}/login?error=auth`)
  }

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.redirect(`${origin}/login?error=auth`)
  }

  // Everyone goes where they were headed, or to the dashboard. Nobody is sent
  // to a freelancer portal any more — not on an app_metadata flag and not
  // because their e-mail address is also in the freelancer list
  // (docs/freelancers-overzicht.md). Supabase's "disable signups" ensures only
  // pre-created accounts reach here.
  return NextResponse.redirect(`${origin}${next ?? '/dashboard'}`)
}
