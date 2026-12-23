import { NextRequest, NextResponse } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { hasClientAccess, isAdminUser } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import Anthropic from '@anthropic-ai/sdk'
import { checkQuotes, parseSnippets } from '@/lib/snippets'

export const maxDuration = 300

const RUN_COLUMNS = 'id, title, snippets, created_by, created_at'

async function allowed(clientId: string | null) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 })
  if (!clientId || !hasClientAccess(user, clientId)) {
    return NextResponse.json({ error: 'Geen toegang tot deze klant.' }, { status: 403 })
  }
  return (await clientToolOff(clientId, 'snippets')) ?? user
}

// De laatste bewaarde zoekbeurten van deze klant.
export async function GET(request: NextRequest) {
  const clientId = new URL(request.url).searchParams.get('clientId')
  const user = await allowed(clientId)
  if (user instanceof Response) return user

  const { data, error } = await createAdminClient().from('snippet_runs').select(RUN_COLUMNS)
    .eq('client_id', clientId!).order('created_at', { ascending: false }).limit(20)
  if (error) {
    // Migratie 0113 nog niet gedraaid: dan is er gewoon nog niets bewaard.
    if (error.code === '42P01' || error.code === 'PGRST205') return NextResponse.json({ runs: [] })
    console.error('Snippets lezen mislukt:', error)
    return NextResponse.json({ error: 'Kon de bewaarde snippets niet laden.' }, { status: 500 })
  }
  return NextResponse.json({ runs: data ?? [], me: user.email, admin: isAdminUser(user) })
}

// Alleen wie de zoekbeurt deed, of een admin.
export async function DELETE(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const clientId = searchParams.get('clientId')
  const id = searchParams.get('id')
  const user = await allowed(clientId)
  if (user instanceof Response) return user
  if (!id) return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })

  let query = createAdminClient().from('snippet_runs').delete().eq('id', id).eq('client_id', clientId!)
  if (!isAdminUser(user)) query = query.eq('created_by', user.email ?? '')
  const { data, error } = await query.select('id')
  if (error || !data?.length) return NextResponse.json({ error: 'Verwijderen mislukt.' }, { status: error ? 500 : 403 })
  return new NextResponse(null, { status: 204 })
}

export async function POST(request: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ error: 'ANTHROPIC_API_KEY niet ingesteld.' }, { status: 500 })
  }

  const { clientId, transcript, podcastName, title } = await request.json()
  const user = await allowed(clientId)
  if (user instanceof Response) return user
  if (!transcript?.trim()) {
    return NextResponse.json({ error: 'Transcript is leeg.' }, { status: 400 })
  }

  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

  try {
    const message = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      messages: [
        {
          role: 'user',
          content: `Je bent een social media expert gespecialiseerd in podcast content voor ${podcastName || 'een sportpodcast'}.

Analyseer onderstaand transcript en selecteer de 6 beste snippets die geschikt zijn als social media clip of audiogram.

Kies fragmenten die:
- Een sterke mening, verrassende uitspraak of emotioneel moment bevatten
- Op zichzelf begrijpelijk zijn zonder context
- Kort genoeg zijn voor social media (15–60 seconden wanneer uitgesproken)
- Geschikt zijn voor Instagram Reels, TikTok of YouTube Shorts

Geef je antwoord als een JSON array met exact dit formaat (geen markdown, enkel pure JSON):
[
  {
    "quote": "De exacte tekst uit het transcript",
    "reden": "Waarom dit een sterke snippet is",
    "platform": ["Instagram Reels", "TikTok"],
    "toon": "confronterend"
  }
]

Mogelijke waarden voor toon: grappig, confronterend, emotioneel, verrassend, inspirerend, controversieel

Transcript:
${transcript}`,
        },
      ],
    })

    const raw = message.content[0].type === 'text' ? message.content[0].text : '[]'
    const snippets = checkQuotes(parseSnippets(raw), transcript)
    if (snippets.length === 0) throw new Error('Geen bruikbare snippets in het antwoord')

    // Mislukt het bewaren, dan krijgt de gebruiker zijn snippets toch.
    const name = typeof title === 'string' && title.trim()
      ? title.trim()
      : transcript.replace(/\s+/g, ' ').trim().slice(0, 60)
    const { data: run, error } = await createAdminClient().from('snippet_runs')
      .insert({ client_id: clientId, title: name, snippets, created_by: user.email })
      .select(RUN_COLUMNS).single()
    if (error) console.error('Snippets bewaren mislukt:', error)
    return NextResponse.json({ snippets, run: run ?? null })
  } catch (err) {
    console.error('Snippets Claude error:', err)
    return NextResponse.json({ error: 'Kon snippets niet verwerken. Probeer opnieuw.' }, { status: 500 })
  }
}
