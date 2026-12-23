import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { MAX_PDF_BYTES, PDF_TOO_BIG } from '@/lib/pdf-upload'
import { hasClientAccess } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Niet ingelogd' }, { status: 401 })

  const formData = await request.formData()
  const file = formData.get('file') as File | null
  const clientId = formData.get('clientId') as string | null

  if (!file || !clientId) {
    return NextResponse.json({ error: 'Bestand en clientId zijn vereist.' }, { status: 400 })
  }
  if (!hasClientAccess(user, clientId)) {
    return NextResponse.json({ error: 'Geen toegang tot deze klant.' }, { status: 403 })
  }
  const off = await clientToolOff(clientId, 'liveshift')
  if (off) return off

  if (file.type !== 'application/pdf') {
    return NextResponse.json({ error: 'Alleen PDF-bestanden zijn toegestaan.' }, { status: 400 })
  }

  if (file.size > MAX_PDF_BYTES) {
    return NextResponse.json({ error: PDF_TOO_BIG }, { status: 400 })
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer())

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (buf: Buffer) => Promise<{ text: string; numpages: number }>

    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('PDF verwerken duurde te lang.')), 30_000)
    )

    const parsed = await Promise.race([pdfParse(buffer), timeout])

    const text = parsed.text?.trim()
    if (!text) {
      return NextResponse.json({
        error: 'Kon geen tekst uit de PDF halen. Controleer of het geen gescand document is.',
      }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('liveshift_embargo_docs')
      .insert({
        client_id: clientId,
        filename: file.name,
        content: text,
        page_count: parsed.numpages ?? null,
        uploaded_by: user.email,
      })
      .select()
      .single()

    if (error) throw error

    // Pas nu het vorige document weg: mislukt het bewaren, dan blijft dat staan.
    const { error: cleanupError } = await supabase
      .from('liveshift_embargo_docs')
      .delete()
      .eq('client_id', clientId)
      .neq('id', data.id)
    if (cleanupError) console.error('Oud embargo-document verwijderen mislukt:', cleanupError)

    return NextResponse.json({ document: data })
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Fout bij verwerken van PDF.'
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
