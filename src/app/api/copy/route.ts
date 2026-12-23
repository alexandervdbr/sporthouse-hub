import { NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { hasClientAccess } from '@/lib/auth-permissions'
import { clientToolOff } from '@/lib/client-tools-server'
import { loadKennisbank } from '@/lib/kennisbank-server'
import { buildCopyPrompt } from '@/lib/copy-prompt'
import Anthropic from '@anthropic-ai/sdk'

export const maxDuration = 300

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return new Response('Niet ingelogd.', { status: 401 })

  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'your_anthropic_api_key') {
    return new Response('ANTHROPIC_API_KEY is niet ingesteld.', { status: 500 })
  }

  const { clientId, clientName, messages, brief, platform, copyTypeName } = await request.json()
  if (!clientId || !hasClientAccess(user, clientId)) {
    return new Response('Geen toegang tot deze klant.', { status: 403 })
  }
  const off = await clientToolOff(clientId, 'copy')
  if (off) return off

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

  const { data: examples } = await examplesQuery

  // Lukt het lezen niet, dan liever copy zonder kennisbank dan geen copy.
  const kennisbank = await loadKennisbank(clientId).catch(err => {
    console.error('Kennisbank lezen mislukt:', err)
    return null
  })

  const systemPrompt = buildCopyPrompt({ clientName, copyTypeName, brief, examples: examples ?? [], kennisbank })

  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

  // Build the message history
  // messages comes from the client: [{role, content}, ...]
  // If it's the first message, we construct it from brief + platform
  const anthropicMessages: Anthropic.MessageParam[] = messages.length > 0
    ? messages
    : [{
        role: 'user' as const,
        content: `${copyTypeName ? `Type: ${copyTypeName}\n` : ''}${platform ? `Platform: ${platform}\n` : ''}Brief: ${brief}\n\nGenereer 10 copy-opties.`,
      }]

  const stream = anthropic.messages.stream({
    model: 'claude-sonnet-4-6',
    max_tokens: 4096, // tien opties met titel en caption passen niet in 2048
    system: systemPrompt,
    messages: anthropicMessages,
  })

  // Return a streaming response
  const encoder = new TextEncoder()
  const readable = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of stream) {
          if (
            chunk.type === 'content_block_delta' &&
            chunk.delta.type === 'text_delta'
          ) {
            controller.enqueue(encoder.encode(chunk.delta.text))
          }
        }
      } catch (err) {
        console.error('Copy generator stream error:', err)
        controller.enqueue(encoder.encode('\n\n⚠️ Er ging iets mis. Probeer opnieuw.'))
      } finally {
        controller.close()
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
