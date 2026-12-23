import { describe, it, expect } from 'vitest'
import { drawCandidates, eligibleComments, isCorrect, usableComments, type GiveawayComment } from '@/lib/giveaway'

const c = (username: string, text: string) => ({ username, text }) as GiveawayComment

describe('isCorrect', () => {
  it.each([
    ['1', '1'], ['Het is 1!', '1'], ['1, denk ik', '1'], ['RONALDO!!!', 'ronaldo'], ['#ronaldo', 'Ronaldo'],
    ['Mbappé', 'mbappe'], ['mbappe', 'Mbappé'], ['ik gok 2-1 😀', '2-1'], ['@vriend Kevin De Bruyne', 'de bruyne'],
    ['C++ natuurlijk', 'c++'], ['3 - 1 voor ons', '3-1'], ['3–1', '3-1'], ['3-1', '3 - 1'],
  ])('"%s" is juist voor "%s"', (text, answer) => expect(isCorrect(text, [answer])).toBe(true))

  it.each([
    ['10', '1'], ['21', '1'], ['1-0', '1'], ['2,1', '1'], ['12-1', '2-1'], ['2-10', '2-1'], ['Ronaldinho', 'Ronaldin'], ['iets', ''], ['1 - 0', '1'], ['13 - 1', '3-1'],
  ])('"%s" is fout voor "%s"', (text, answer) => expect(isCorrect(text, [answer])).toBe(false))

  it('aanvaardt elke variatie', () => expect(isCorrect('cr7', ['Ronaldo', ' CR7 '])).toBe(true))
})

describe('deelnemers', () => {
  it('slaat onvolledige rijen over', () => {
    expect(usableComments([c('jan', 'x'), { username: 'piet' }, { text: 'x' }, c('', 'x')])).toEqual([c('jan', 'x')])
  })
  it('telt elke gebruiker één keer', () => {
    expect(eligibleComments([c('Jan', 'x'), c('jan', 'x'), c('piet', 'y')], 'x').map(e => e.username)).toEqual(['Jan'])
  })
  it('laat zonder antwoord iedereen één keer meedoen', () => {
    expect(eligibleComments([c('Jan', 'x'), c('jan', 'y'), c('piet', 'z')], ' ').map(e => e.username)).toEqual(['Jan', 'piet'])
    expect(eligibleComments([c('Jan', 'x')], ',')).toEqual([])
  })
  it('sluit alle vorige winnaars uit, tenzij iedereen al aan de beurt was', () => {
    const [a, b, d] = [c('a', 'x'), c('b', 'x'), c('d', 'x')]
    expect(drawCandidates([a, b, d], [])).toEqual([a, b, d])
    expect(drawCandidates([a, b, d], [a, b])).toEqual([d])
    expect(drawCandidates([a], [a])).toEqual([a])
  })
})
