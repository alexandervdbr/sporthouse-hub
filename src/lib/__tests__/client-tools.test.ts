import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { BIOCARTIS_ENABLED, BRIEFING_BUILDER_ENABLED, LIVESHIFT_ENABLED } from '@/lib/features'
import {
  TOOL_CATALOG, MANAGEABLE_TOOLS, clientHasTool, getAvailableTools, toOverrides, toOverridesByClient,
  type ToolPermissions,
} from '@/lib/client-tools'

const ALL: ToolPermissions = { isAdmin: true, canSeeWelkom: true, canSeeFinancien: true, canSeeAdministratie: true }
const NONE: ToolPermissions = { isAdmin: false, canSeeWelkom: false, canSeeFinancien: false, canSeeAdministratie: false }

const klant = { name: 'Club Brugge', category: 'klant' as const }
const podcast = { name: 'MIDMID', category: 'podcast' as const }
const sporthouse = { name: 'Sporthouse', category: 'intern' as const }

const ids = (tools: { id: string }[]) => tools.map(t => t.id)

describe('clientHasTool', () => {
  it('volgt de standaard zolang niets is ingesteld', () => {
    expect(clientHasTool(klant, 'copy', {})).toBe(true)
    expect(clientHasTool(klant, 'snippets', {})).toBe(false)
    expect(clientHasTool(podcast, 'snippets', {})).toBe(true)
    expect(clientHasTool(klant, 'giveaway', {})).toBe(false)
  })

  it('een instelling wint van de standaard, in beide richtingen', () => {
    expect(clientHasTool(klant, 'copy', { copy: false })).toBe(false)
    expect(clientHasTool(klant, 'giveaway', { giveaway: true })).toBe(true)
    expect(clientHasTool(podcast, 'snippets', { snippets: false })).toBe(false)
  })

  it('interne tools bestaan alleen bij Sporthouse en zijn niet uit te zetten', () => {
    expect(clientHasTool(sporthouse, 'finance', {})).toBe(true)
    expect(clientHasTool(sporthouse, 'finance', { finance: false })).toBe(true)
    expect(clientHasTool(klant, 'finance', { finance: true })).toBe(false)
  })

  it('onbekende tools heeft niemand', () => {
    expect(clientHasTool(klant, 'bestaat-niet', { 'bestaat-niet': true })).toBe(false)
  })
})

it.each([['liveshift', LIVESHIFT_ENABLED], ['briefing-builder', BRIEFING_BUILDER_ENABLED], ['biocartis', BIOCARTIS_ENABLED]])(
  '%s volgt de koelkast, ook als een admin hem ooit aanzette', (id, enabled) => {
    expect(clientHasTool(klant, id, { [id]: true })).toBe(enabled)
    expect(ids(getAvailableTools(klant, ALL, { [id]: true })).includes(id)).toBe(enabled)
    expect(ids(MANAGEABLE_TOOLS).includes(id)).toBe(enabled)
  })

describe('getAvailableTools', () => {
  it('combineert klant en gebruiker', () => {
    expect(ids(getAvailableTools(sporthouse, ALL, {}))).toContain('analytics')
    expect(ids(getAvailableTools(sporthouse, NONE, {}))).not.toContain('analytics')
    expect(ids(getAvailableTools(sporthouse, NONE, {}))).not.toContain('finance')
  })

  it('houdt de volgorde van de catalogus', () => {
    const got = ids(getAvailableTools(klant, ALL, { giveaway: true, 'club-lookup': true }))
    const order = ids(TOOL_CATALOG).filter(id => got.includes(id))
    expect(got).toEqual(order)
  })
})

describe('toOverrides', () => {
  it('laat onbekende en interne tools vallen', () => {
    expect(toOverrides([
      { tool_id: 'giveaway', enabled: true },
      { tool_id: 'finance', enabled: false },
      { tool_id: 'weg', enabled: true },
    ])).toEqual({ giveaway: true })
  })

  it('kan tegen een mislukte query', () => {
    expect(toOverrides(null)).toEqual({})
    expect(toOverridesByClient(undefined)).toEqual({})
  })

  it('groepeert per klant', () => {
    expect(toOverridesByClient([
      { client_id: 'a', tool_id: 'copy', enabled: false },
      { client_id: 'b', tool_id: 'giveaway', enabled: true },
    ])).toEqual({ a: { copy: false }, b: { giveaway: true } })
  })
})

describe('toolpagina’s', () => {
  const clientDir = path.resolve(__dirname, '../../app/(app)/clients/[id]')
  // Mappen onder clients/[id] die geen tool zijn.
  const NOT_A_TOOL = new Set(['chat'])

  function pages(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
      const full = path.join(dir, e.name)
      if (e.isDirectory()) return pages(full)
      return e.name === 'page.tsx' ? [full] : []
    })
  }

  it('elke toolpagina heeft de poort met een bekende tool', () => {
    for (const entry of fs.readdirSync(clientDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || NOT_A_TOOL.has(entry.name)) continue
      for (const page of pages(path.join(clientDir, entry.name))) {
        const src = fs.readFileSync(page, 'utf8')
        const m = src.match(/requireClientTool\([^,]+,[^,]+,\s*'([^']+)'\)/)
        expect(m, `${path.relative(clientDir, page)} roept requireClientTool niet aan`).not.toBeNull()
        expect(TOOL_CATALOG.some(t => t.id === m![1]), `${m![1]} staat niet in TOOL_CATALOG`).toBe(true)
      }
    }
  })

  it('elke beheerbare tool wijst naar een pagina die bestaat', () => {
    for (const t of MANAGEABLE_TOOLS) {
      const segment = t.href('x').replace('/clients/x/', '')
      expect(fs.existsSync(path.join(clientDir, segment, 'page.tsx')), `${t.id}: pagina ontbreekt`).toBe(true)
    }
  })
})
