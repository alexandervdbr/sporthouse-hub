import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanTranscript } from '@/lib/transcript'

describe('cleanTranscript', () => {
  it('leest vtt met sprekers', () => {
    expect(cleanTranscript('WEBVTT\n\nNOTE x\n\n1\n00:00:01.000 --> 00:00:03.000\n<v Jan Peeters>Dag\nallemaal</v>\n\n00:03.000 --> 00:05.000\n<v An>Hallo</v>'))
      .toBe('Jan Peeters: Dag allemaal\nAn: Hallo')
  })
  it('leest srt en Windows-regeleindes', () => {
    expect(cleanTranscript('1\r\n00:00:01,000 --> 00:00:02,000\r\nEen\r\n\r\n2\r\n00:00:02,000 --> 00:00:03,000\r\n<i>Twee</i>')).toBe('Een\nTwee')
  })
  it('laat gewone tekst staan', () => {
    expect(cleanTranscript('\uFEFF10:30 Jan: start\n\n2027 wordt goed ')).toBe('10:30 Jan: start\n\n2027 wordt goed')
  })
})

it('de klantkop toont het logo uit de instellingen', () => {
  const layout = readFileSync(join(process.cwd(), 'src/app/(app)/clients/[id]/layout.tsx'), 'utf8')
  expect(layout).toContain('getLogo(c.name, c.logo_url)')
  expect(layout).not.toContain('/logos/')
})
