/** The master palette. Every sprite and the scene draw from these colours only. */
export const INK = {
  ink: '#10142b',
  night0: '#141a3d',
  night1: '#1b2252',
  night2: '#232d66',
  night3: '#2f3c7e',
  snow0: '#f6f3ea',
  snow1: '#dde3ef',
  snow2: '#b4c0db',
  snow3: '#8291bb',
  pine0: '#0c3328',
  pine1: '#145238',
  pine2: '#1f7245',
  pine3: '#379554',
  pine4: '#62b765',
  bark0: '#352013',
  bark1: '#5a3820',
  bark2: '#7d5232',
  red0: '#6a1327',
  red1: '#a3203b',
  red2: '#d6384b',
  red3: '#f07a7a',
  gold0: '#7a4a12',
  gold1: '#bf7a1f',
  gold2: '#efb43c',
  gold3: '#ffe38f',
  blue0: '#1c3c78',
  blue1: '#2e6cbd',
  blue2: '#6dafeb',
  blue3: '#b8ddfa',
  teal0: '#0e4d52',
  teal1: '#1a8781',
  teal2: '#5ccfbc',
  plum0: '#3b1a4f',
  plum1: '#682c85',
  plum2: '#a25bc2',
  rose0: '#88294f',
  rose1: '#d6648d',
  rose2: '#f3a6c0',
  kraft0: '#6f4a2b',
  kraft1: '#a27445',
  kraft2: '#cd9f66',
  copper: '#c4673a',
  orange0: '#94461b',
  orange1: '#e5843a',
  orange2: '#f7b56d',
  coal0: '#262938',
  coal1: '#3a3e55',
  coal2: '#555a77',
  silver0: '#868fa9',
  silver1: '#c5cde0',
  cream: '#f2e4c2',
  white: '#ffffff',
} as const

export type InkName = keyof typeof INK

export interface GiftPalette {
  name: string
  /** Shadow, base and light shades of the wrapping or glass. */
  wrap: readonly [string, string, string]
  /** Colour of the printed pattern. */
  pattern: string
  /** Shadow and base shades of the ribbon. */
  ribbon: readonly [string, string]
}

export const PRESENT_PALETTES: readonly GiftPalette[] = [
  { name: 'holly', wrap: [INK.red0, INK.red1, INK.red2], pattern: INK.gold2, ribbon: [INK.gold1, INK.gold2] },
  { name: 'pine', wrap: [INK.pine0, INK.pine1, INK.pine2], pattern: INK.snow0, ribbon: [INK.red1, INK.red2] },
  { name: 'midnight', wrap: [INK.blue0, INK.blue1, INK.blue2], pattern: INK.silver1, ribbon: [INK.silver0, INK.silver1] },
  { name: 'plum', wrap: [INK.plum0, INK.plum1, INK.plum2], pattern: INK.rose2, ribbon: [INK.gold1, INK.gold2] },
  { name: 'lagoon', wrap: [INK.teal0, INK.teal1, INK.teal2], pattern: INK.cream, ribbon: [INK.copper, INK.orange1] },
  { name: 'candy', wrap: [INK.snow2, INK.snow1, INK.snow0], pattern: INK.red2, ribbon: [INK.red1, INK.red2] },
  { name: 'kraft', wrap: [INK.kraft0, INK.kraft1, INK.kraft2], pattern: INK.cream, ribbon: [INK.red0, INK.red1] },
  { name: 'gilt', wrap: [INK.gold0, INK.gold1, INK.gold2], pattern: INK.gold3, ribbon: [INK.red1, INK.red2] },
  { name: 'rose', wrap: [INK.rose0, INK.rose1, INK.rose2], pattern: INK.snow0, ribbon: [INK.plum1, INK.plum2] },
  { name: 'coal', wrap: [INK.coal0, INK.coal1, INK.coal2], pattern: INK.gold2, ribbon: [INK.gold1, INK.gold2] },
  { name: 'sky', wrap: [INK.blue1, INK.blue2, INK.blue3], pattern: INK.snow0, ribbon: [INK.red1, INK.red2] },
  { name: 'ember', wrap: [INK.orange0, INK.orange1, INK.orange2], pattern: INK.pine0, ribbon: [INK.pine1, INK.pine2] },
]

/** Ornaments hang on green branches, so no palette here is green. */
export const ORNAMENT_PALETTES: readonly GiftPalette[] = [
  { name: 'holly', wrap: [INK.red0, INK.red1, INK.red2], pattern: INK.gold2, ribbon: [INK.gold1, INK.gold2] },
  { name: 'midnight', wrap: [INK.blue0, INK.blue1, INK.blue2], pattern: INK.snow0, ribbon: [INK.silver0, INK.silver1] },
  { name: 'plum', wrap: [INK.plum0, INK.plum1, INK.plum2], pattern: INK.rose2, ribbon: [INK.gold1, INK.gold2] },
  { name: 'lagoon', wrap: [INK.teal0, INK.teal1, INK.teal2], pattern: INK.cream, ribbon: [INK.silver0, INK.silver1] },
  { name: 'frost', wrap: [INK.snow2, INK.snow1, INK.snow0], pattern: INK.blue1, ribbon: [INK.silver0, INK.silver1] },
  { name: 'gilt', wrap: [INK.gold0, INK.gold1, INK.gold2], pattern: INK.red1, ribbon: [INK.gold1, INK.gold2] },
  { name: 'rose', wrap: [INK.rose0, INK.rose1, INK.rose2], pattern: INK.snow0, ribbon: [INK.silver0, INK.silver1] },
  { name: 'ember', wrap: [INK.orange0, INK.orange1, INK.orange2], pattern: INK.gold3, ribbon: [INK.gold1, INK.gold2] },
  { name: 'sky', wrap: [INK.blue1, INK.blue2, INK.blue3], pattern: INK.white, ribbon: [INK.silver0, INK.silver1] },
  { name: 'copper', wrap: [INK.kraft0, INK.copper, INK.orange2], pattern: INK.cream, ribbon: [INK.gold1, INK.gold2] },
]
