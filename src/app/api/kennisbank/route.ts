import { NextRequest, NextResponse } from 'next/server'
import { createClient, createAdminClient } from '@/lib/supabase/server'
import { canSeeClient, canEditKennisbank } from '@/lib/kennisbank-access'
import { ALL_QUESTIONS, isCustomKey } from '@/lib/kennisbank-questions'

// Antwoorden op de vaste vragenlijst per klant. Onbekende sleutels worden
// geweigerd, zodat er geen rijen ontstaan die bij geen enkele vraag horen.
const VALID_KEYS = new Set(ALL_QUESTIONS.map(q => q.key))

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Niet ingelogd.' }, { status: 401 })

  const clientId = new URL(req.url).searchParams.get('clientId')
  if (!clientId) return NextResponse.json({ error: 'clientId ontbreekt.' }, { status: 400 })
  if (!canSeeClient(user, clientId)) return NextResponse.json({ error: 'Geen toegang.' }, { status: 403 })

  const admin = createAdminClient()
  const { data, error } = await admin
    .from('client_knowledge')
    .select('question_key, answer, title, sort_order, updated_at, updated_by')
    .eq('client_id', clientId)

  // Geen lege kennisbank tonen: dan lijkt alles weg en begint iemand opnieuw.
  if (error) {
    console.error('Kennisbank lezen mislukt:', error)
    return NextResponse.json({ error: 'Kon de kennisbank niet laden.' }, { status: 500 })
  }

  const answers: Record<string, string> = {}
  const sections: { key: string; title: string; answer: string; sort_order: number }[] = []
  const meta: Record<string, { updated_at: string; updated_by: string | null }> = {}
  for (const row of data ?? []) {
    if (isCustomKey(row.question_key)) {
      sections.push({
        key: row.question_key,
        title: row.title ?? '',
        answer: row.answer,
        sort_order: row.sort_order ?? 0,
      })
    } else {
      answers[row.question_key] = row.answer
    }
    meta[row.question_key] = { updated_at: row.updated_at, updated_by: row.updated_by }
  }
  sections.sort((a, b) => a.sort_order - b.sort_order)

  return NextResponse.json({ answers, sections, meta, canEdit: canEditKennisbank(user, clientId) })
}

export async function PUT(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Niet ingelogd.' }, { status: 401 })

  // `base`: per sleutel wanneer de versie die deze gebruiker zag bewaard is.
  const { clientId, answers, sections, base } = await req.json()
  if (!clientId || typeof answers !== 'object' || answers === null) {
    return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
  }
  if (!canEditKennisbank(user, clientId)) {
    return NextResponse.json({ error: 'Je hebt geen rechten om deze kennisbank te bewerken.' }, { status: 403 })
  }

  const now = new Date().toISOString()
  let rows = Object.entries(answers as Record<string, unknown>)
    .filter(([key, value]) => VALID_KEYS.has(key) && typeof value === 'string')
    .map(([question_key, value]) => ({
      client_id: clientId,
      question_key,
      answer: (value as string).trim(),
      // Ook hier invullen: in één upsert krijgt een rij zonder deze kolommen
      // null zodra een eigen sectie ze wel heeft, en dan weigert de database.
      title: null,
      sort_order: 0,
      updated_at: now,
      updated_by: user.email,
    })) as Record<string, unknown>[]

  // Eigen secties: sleutel moet met 'custom:' beginnen, titel is verplicht —
  // zonder titel is het geen sectie maar losse tekst.
  if (Array.isArray(sections)) {
    for (const s of sections) {
      if (!s || typeof s.key !== 'string' || !isCustomKey(s.key)) continue
      if (typeof s.title !== 'string' || !s.title.trim()) continue
      rows.push({
        client_id: clientId,
        question_key: s.key,
        answer: typeof s.answer === 'string' ? s.answer.trim() : '',
        title: s.title.trim(),
        sort_order: Number.isFinite(s.sort_order) ? s.sort_order : 0,
        updated_at: now,
        updated_by: user.email,
      })
    }
  }

  if (rows.length === 0) return NextResponse.json({ saved: 0 })

  const admin = createAdminClient()

  // Heeft een collega intussen hetzelfde antwoord gewijzigd, dan wordt dat niet
  // overschreven maar teruggestuurd, zodat de gebruiker kan kiezen.
  let conflicts: { question_key: string; answer: string; title: string | null; updated_at: string; updated_by: string | null }[] = []
  if (base && typeof base === 'object') {
    const { data: current, error: readError } = await admin
      .from('client_knowledge')
      .select('question_key, answer, title, updated_at, updated_by')
      .eq('client_id', clientId)
      .in('question_key', rows.map(r => r.question_key as string))
    if (readError) return NextResponse.json({ error: 'Opslaan mislukt.' }, { status: 500 })
    conflicts = (current ?? []).filter(c => {
      const mine = rows.find(r => r.question_key === c.question_key)!
      const seen = (base as Record<string, unknown>)[c.question_key]
      const same = typeof seen === 'string' && new Date(seen).getTime() === new Date(c.updated_at).getTime()
      return !same && (c.answer !== mine.answer || (c.title ?? null) !== mine.title)
    })
    rows = rows.filter(r => !conflicts.some(c => c.question_key === r.question_key))
    if (rows.length === 0) return NextResponse.json({ saved: 0, updated_at: now, conflicts })
  }

  const { error } = await admin
    .from('client_knowledge')
    .upsert(rows, { onConflict: 'client_id,question_key' })

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ saved: rows.length, updated_at: now, conflicts })
}

// Een eigen sectie verwijderen. Antwoorden op vaste vragen worden nooit
// verwijderd — leegmaken volstaat daar.
export async function DELETE(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Niet ingelogd.' }, { status: 401 })

  const { searchParams } = new URL(req.url)
  const clientId = searchParams.get('clientId')
  const key = searchParams.get('key')
  if (!clientId || !key) return NextResponse.json({ error: 'Ongeldig verzoek.' }, { status: 400 })
  if (!isCustomKey(key)) return NextResponse.json({ error: 'Alleen eigen secties kunnen verwijderd worden.' }, { status: 400 })
  if (!canEditKennisbank(user, clientId)) {
    return NextResponse.json({ error: 'Geen rechten.' }, { status: 403 })
  }

  const admin = createAdminClient()
  const { error } = await admin
    .from('client_knowledge')
    .delete()
    .eq('client_id', clientId)
    .eq('question_key', key)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return new NextResponse(null, { status: 204 })
}
