import { beforeAll, describe, expect, it } from 'vitest'
import type { TreeSnapshot } from '../../shared/types/gift'
import { hashString } from '../../shared/utils/art/random'
import { statRows } from '../../shared/utils/art/stats'
import { renderTreeForTerminal } from '../../shared/utils/art/terminal'

const id = (n: number) => [0, 1, 2].map(k => hashString(`term:${n}:${k}`).toString(16).padStart(8, '0')).join('').slice(0, 20)
const tree = (presents: number, ornaments: number, newThisChristmas: number): TreeSnapshot => ({
  stats: { presents, ornaments, newThisChristmas },
  presents: Array.from({ length: presents }, (_, i) => id(i)),
  ornaments: Array.from({ length: ornaments }, (_, i) => id(1_000_000 + i)),
})
const one = tree(1, 0, 0)
const large = tree(50_000, 20_000, 8243)
const ESC = String.fromCharCode(27)
const ESCAPE = new RegExp(`${ESC}\\[[\\d;]*m`, 'g')

function artLines(output: string) {
  const lines = output.split('\n')
  return lines.slice(0, lines.indexOf(''))
}

describe('terminal tree', () => {
  for (const [name, snapshot] of [['one gift', one], ['50,000 presents and 20,000 ornaments', large]] as const) {
    describe(name, () => {
      let coloured = ''
      let plain = ''
      beforeAll(() => {
        coloured = renderTreeForTerminal(snapshot)
        plain = renderTreeForTerminal(snapshot, { colour: false })
      })

      it('draws the same text every time', () => {
        expect(renderTreeForTerminal(snapshot)).toBe(coloured)
        expect(renderTreeForTerminal(snapshot, { colour: false })).toBe(plain)
      })

      it('fits 80 columns in colour, two pixels per half block', () => {
        const output = coloured
        const art = artLines(output)
        expect(art.length).toBeGreaterThan(10)
        expect(art.length).toBeLessThan(80)
        for (const line of art) {
          expect(line).toMatch(new RegExp(`${ESC}\\[38;2;\\d+;\\d+;\\d+m${ESC}\\[48;2;\\d+;\\d+;\\d+m`))
          expect(line.endsWith('\x1B[0m')).toBe(true)
          expect([...line.replace(ESCAPE, '')]).toHaveLength(80)
        }
        for (const line of output.split('\n')) expect([...line.replace(ESCAPE, '')].length).toBeLessThanOrEqual(80)
      })

      it('has a plain variant with no colour codes that fits 80 columns', () => {
        const output = plain
        expect(output).not.toContain('\x1B')
        for (const line of output.split('\n')) expect(line.length).toBeLessThanOrEqual(80)
        expect(output).toContain('^')
        expect(output).toMatch(/[#o]/)
      })

      it('ends with the four stats, worded and ordered as the stats panel words them, and the site address', () => {
        for (const colour of [true, false]) {
          const tail = renderTreeForTerminal(snapshot, { colour, columns: 200 }).trimEnd().split('\n').slice(-3).join('\n')
          expect(tail).toContain(statRows(snapshot.stats, 'en-GB').map(row => `${row.value} ${row.label}`).join(' · '))
          expect(tail).toMatch(/sponsorships? this Christmas · [\d,]+ sponsorships? in all · [\d,]+ thank-yous? · [\d.]+ m tall/)
          expect(tail.trim().endsWith('merrychristmas.dev')).toBe(true)
        }
      })
    })
  }

  it('honours a narrower width and the locale', () => {
    const output = renderTreeForTerminal(large, { columns: 40, colour: false, locale: 'en-US' })
    for (const line of output.split('\n')) expect(line.length).toBeLessThanOrEqual(40)
    expect(output).toMatch(/[\d.]+ ft tall/)
  })
})
