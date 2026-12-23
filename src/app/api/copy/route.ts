import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { hasClientAccess } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import { loadKennisbank } from '@/lib/kennisbank-server'
import { buildCopyPrompt, FEEDBACK_MAX_COUNT } from '@/lib/copy-prompt'
import Anthropic from '@anthropic-ai/sdk'

export const maxDuration = 300

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Niet ingelogd.', { status: 401 })

  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'your_anthropic_api_key') {
    return new Response('ANTHROPIC_API_KEY is niet ingesteld.', { status: 500 })
  }

  const { clientId, clientName, messages, brief, copyTypeName } = await request.json()
  if (!clientId || !hasClientAccess(user, clientId)) {
    return new Response('Geen toegang tot deze klant.', { status: 403 })
  }
  const off = await clientToolOff(clientId, 'copy')
  if (off) return off

  // Het hele gesprek, met de brief als eerste bericht. Een tabblad van voor deze
  // versie stuurt de brief nog apart.
  const history: Anthropic.Beta.BetaMessageParam[] = (Array.isArray(messages) && messages.length > 0 ? messages : [{ role: 'user', content: brief }])
    .filter((m: { role?: unknown; content?: unknown }) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim() !== '')
    .map((m: { role: 'user' | 'assistant'; content: string }) => ({ role: m.role, content: m.content }))
  if (history[0]?.role !== 'user') return new Response('Geef een brief.', { status: 400 })
  const asked = history.filter(m => m.role === 'user').map(m => m.content).join('\n')

  // Fetch copy examples — scoped to the selected type (or general if no type selected)
  let examplesQuery = supabase
    .from('copy_examples')
    .select('content, platform')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false })
    .limit(20)

  if (copyTypeName) {
    examplesQuery = examplesQuery.eq('copy_type_name', copyTypeName)
  } else {
    examplesQuery = examplesQuery.is('copy_type_name', null)
  }

  const [{ data: examples }, { data: feedback, error: feedbackError }] = await Promise.all([
    examplesQuery,
    supabase.from('copy_feedback').select('feedback, example')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .limit(FEEDBACK_MAX_COUNT),
  ])
  if (feedbackError) console.error('Vaste feedback lezen mislukt:', feedbackError)

  // Lukt het lezen niet, dan liever copy zonder kennisbank dan geen copy.
  const kennisbank = await loadKennisbank(clientId).catch(err => {
    console.error('Kennisbank lezen mislukt:', err)
    return null
  })

  const systemPrompt = buildCopyPrompt({ clientName, copyTypeName, brief: asked, examples: examples ?? [], kennisbank, feedback: feedback ?? [] })

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

  history[0].content = `${copyTypeName ? `Type: ${copyTypeName}\n` : ''}Brief: ${history[0].content}\n\nGenereer 10 copy-opties.`

  const stream = anthropic.beta.messages.stream({
    model: 'claude-opus-5-6',
    max_tokens: 16000, // het nadenken telt mee
    output_config: { effort: 'medium' },
    // Weigert het model onterecht, dan neemt een ander model het over.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: systemPrompt,
    messages: history,
  })

  const encoder = new TextEncoder()
  const readable = new ReadableStream({
    async start(controller) {
      try {
        let empty = true
        let stopReason: string | null = null
        for await (const chunk of stream) {
          if (chunk.type === 'content_block_delta' && chunk.delta.type === 'text_delta') {
            empty = false
            controller.enqueue(encoder.encode(chunk.delta.text))
          } else if (chunk.type === 'message_delta') {
            stopReason = chunk.delta.stop_reason
          }
        }
        if (empty || stopReason === 'refusal') throw new Error(`Geen bruikbaar antwoord (${stopReason})`)
        controller.close()
      } catch (err) {
        // De verbinding afbreken in plaats van een foutzin meesturen: het scherm
        // bewaart anders die zin als copy.
        console.error('Copy generator stream error:', err)
        controller.error(err)
      }
    },
  })

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-cache',
    },
  })
}
