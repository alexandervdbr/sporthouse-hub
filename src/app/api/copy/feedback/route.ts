import { NextRequest } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { hasClientAccess, hasSection } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import { FEEDBACK_MAX_COUNT, FEEDBACK_MAX_LENGTH } from '@/lib/copy-prompt'

// Feedback die de Copy Generator voor deze klant altijd meekrijgt. Ze werkt door
// in de copy van iedereen, dus schrijven vraagt hetzelfde recht als
// stijlvoorbeelden. Lezen doet het scherm rechtstreeks (RLS).

async function denied(clientId: unknown) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response: new Response('Niet ingelogd.', { status: 401 }) }
  if (typeof clientId !== 'string' || !hasClientAccess(user, clientId)) {
    return { response: new Response('Geen toegang tot deze klant.', { status: 403 }) }
  }
  if (!hasSection(user, 'stijlvoorbeelden')) {
    return { response: new Response('Je mag geen vaste feedback beheren.', { status: 403 }) }
  }
  return { response: await clientToolOff(clientId, 'copy'), email: user.email }
}

export async function POST(request: NextRequest) {
  const { clientId, feedback, example } = await request.json()
  const { response, email } = await denied(clientId)
  if (response) return response

  const text = typeof feedback === 'string' ? feedback.trim() : ''
  if (!text) return new Response('Vul je feedback in.', { status: 400 })
  if (text.length > FEEDBACK_MAX_LENGTH) {
    return new Response(`Hou het korter dan ${FEEDBACK_MAX_LENGTH} tekens.`, { status: 400 })
  }

  const admin = createAdminClient()
  // Een grens in plaats van stil de oudste laten vallen: "altijd" is altijd.
  const { count, error: countError } = await admin
    .from('copy_feedback').select('id', { count: 'exact', head: true }).eq('client_id', clientId)
  if (countError) return new Response('Bewaren mislukt.', { status: 500 })
  if ((count ?? 0) >= FEEDBACK_MAX_COUNT) {
    return new Response(`Er staan al ${FEEDBACK_MAX_COUNT} punten. Verwijder er eerst een paar in het tabblad Feedback.`, { status: 409 })
  }

  const { data, error } = await admin.from('copy_feedback').insert({
    client_id: clientId,
    feedback: text,
    example: typeof example === 'string' && example.trim() ? example.trim().slice(0, FEEDBACK_MAX_LENGTH) : null,
    created_by: email,
  }).select().single()
  if (error) return new Response('Bewaren mislukt.', { status: 500 })
  return Response.json(data)
}

export async function DELETE(request: NextRequest) {
  const params = new URL(request.url).searchParams
  const clientId = params.get('clientId')
  const id = params.get('id')
  const { response } = await denied(clientId)
  if (response) return response
  if (!id) return new Response('Geen feedback opgegeven.', { status: 400 })

  const { error } = await createAdminClient().from('copy_feedback').delete().eq('id', id).eq('client_id', clientId)
  if (error) return new Response('Verwijderen mislukt.', { status: 500 })
  return Response.json({ ok: true })
}
