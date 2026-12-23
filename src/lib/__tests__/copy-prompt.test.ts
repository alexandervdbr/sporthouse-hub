import { describe, it, expect } from 'vitest'
import { buildCopyPrompt, type CopyPromptInput } from '@/lib/copy-prompt'

const build = (over: Partial<CopyPromptInput> = {}) => buildCopyPrompt({ clientName: 'Pro League', examples: [], kennisbank: null, ...over })
const kennis = (answers: Record<string, string>, sections: { key: string; title: string; answer: string; sort_order: number }[] = []) => ({ kennisbank: { answers, sections } })

describe('buildCopyPrompt', () => {
  it('laat de taalafspraak voorgaan op "altijd Nederlands"', () => {
    expect(build()).toContain('Schrijf altijd in het Nederlands')
    const p = build(kennis({ taal: 'Mix van NL en FR' }))
    expect(p).toContain('Mix van NL en FR')
    expect(p).not.toContain('altijd in het Nederlands')
  })
  it('vraagt geen algemene professionele stijl als de toon ingevuld is', () => {
    expect(build()).toContain('algemene professionele stijl')
    expect(build(kennis({ toon: 'Uberpositief' }))).not.toContain('algemene professionele stijl')
  })
  it('zet schrijfafspraken na de achtergrond en de stijlvoorbeelden', () => {
    const p = build({ ...kennis({ verboden: 'Pyro', doelgroep: 'Fans' }), examples: [{ content: 'Voorbeeld', platform: 'X' }] })
    expect(p.indexOf('Fans')).toBeLessThan(p.indexOf('Voorbeeld'))
    expect(p.indexOf('Voorbeeld')).toBeLessThan(p.indexOf('Pyro'))
    expect(p).toContain('gebruik je nooit')
  })
  it('houdt interne gegevens uit de prompt, en eigen secties erin', () => {
    const p = build(kennis({ contactpersonen: 'Jan 0470', kpi: 'bereik' }, [{ key: 'custom:1', title: 'Hashtags per club', answer: '#CLU', sort_order: 0 }]))
    expect(p).not.toMatch(/0470|bereik/)
    expect(p).toContain('#CLU')
  })
  it('zwijgt over afspraken als er geen kennisbank is', () => {
    expect(build()).not.toMatch(/afspraken|undefined|false|null/i)
  })
  it('houdt Unibet Experts in het Engels en MOTM bij Pro League', () => {
    expect(build({ clientName: 'Unibet Experts', ...kennis({ taal: 'x' }) })).toContain('ALTIJD in het Engels')
    expect(build({ brief: 'Man of the Match: Vanaken' })).toContain('#jupilerMOTM')
    expect(build({ brief: 'Speeldag 3' })).not.toContain('#jupilerMOTM')
  })
  it('zet vaste feedback na de stijlvoorbeelden, met de copy waarover ze ging', () => {
    const p = build({ examples: [{ content: 'Voorbeeld', platform: null }], feedback: [{ feedback: 'Te braaf', example: 'Wat een\nmatch' }] })
    expect(p.indexOf('Voorbeeld')).toBeLessThan(p.indexOf('- Te braaf'))
    expect(p).toContain('"Wat een match"')
    expect(build()).not.toContain('FEEDBACK')
  })
})
