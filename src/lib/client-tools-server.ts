// Serverkant van tools per klant (zie src/lib/client-tools.ts).
import { redirect } from 'next/navigation'
import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createAdminClient } from '@/lib/supabase/server'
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

// Dezelfde poort voor de API: geeft het antwoord om terug te sturen als deze
// klant de tool niet heeft, anders null. Controleer eerst hasClientAccess —
// dit gaat over de klant, niet over wie er kijkt.
//
// Niet gebruikt bij miniaturen en posters van bestanden: die worden per tegel
// opgevraagd, en dan kost elke map tientallen extra verzoeken.
export async function clientToolOff(clientId: string, toolId: string): Promise<NextResponse | null> {
  const { data: client, error } = await createAdminClient()
    .from('clients')
    .select('name, category, client_tools(tool_id, enabled)')
    .eq('id', clientId)
    .maybeSingle()
  if (error) {
    console.error('Tools van klant lezen mislukt:', error)
    return NextResponse.json({ error: 'Kon de tools van deze klant niet controleren. Probeer opnieuw.' }, { status: 500 })
  }
  if (client && clientHasTool(client, toolId, toOverrides(client.client_tools))) return null
  return NextResponse.json({ error: 'Deze tool staat uit voor deze klant.' }, { status: 403 })
}
