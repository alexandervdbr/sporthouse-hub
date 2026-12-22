// Serverkant van tools per klant (zie src/lib/client-tools.ts).
import { redirect } from 'next/navigation'
import type { SupabaseClient } from '@supabase/supabase-js'
import { clientHasTool, toOverrides, type ToolClient, type ToolOverrides } from '@/lib/client-tools'

// De afwijkende instellingen van één klant. Faalt de query (bv. migratie
// 0108 nog niet gedraaid), dan gelden gewoon de standaarden.
export async function loadToolOverrides(supabase: SupabaseClient, clientId: string): Promise<ToolOverrides> {
  const { data } = await supabase
    .from('client_tools')
    .select('tool_id, enabled')
    .eq('client_id', clientId)
  return toOverrides(data)
}

// Poort voor een toolpagina onder src/app/(app)/clients/[id]/: heeft deze
// klant de tool niet, dan terug naar zijn toolsoverzicht. Zo werkt een
// uitgezette tool ook niet via een rechtstreekse link.
export async function requireClientTool(
  supabase: SupabaseClient,
  client: ToolClient & { id: string },
  toolId: string,
): Promise<void> {
  const overrides = await loadToolOverrides(supabase, client.id)
  if (!clientHasTool(client, toolId, overrides)) redirect(`/clients/${client.id}`)
}
