import type { SiteTheme } from '../renderer'
import { INK } from './palette'

const CREAM = '#f2e4c2'

function frame(edge: string, light: string, dark: string, fill: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='8' height='8' viewBox='0 0 8 8' shape-rendering='crispEdges'><path fill='${edge}' d='M2 0h4v1H2zM1 1h1v1H1zM6 1h1v1H6zM0 2h1v4H0zM7 2h1v4H7zM1 6h1v1H1zM6 6h1v1H6zM2 7h4v1H2z'/><path fill='${light}' d='M2 1h4v1H2zM1 2h1v4H1z'/><path fill='${dark}' d='M6 2h1v4H6zM2 6h4v1H2z'/><path fill='${fill}' d='M2 2h4v4H2z'/></svg>`
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 2 fill / calc(var(--unit) * 2) stretch`
}

const N = 4

/**
 * The tag's outline with its notch on the left, as points of `[fraction, units]` per axis:
 * `fraction` of the paper's size plus `units` of the unit. The notch steps in by one unit
 * per row, so its corners read as pixels.
 */
const TAG_OUTLINE: [[number, number], [number, number]][] = [
  [[0, N], [0, 0]], [[1, 0], [0, 0]], [[1, 0], [1, 0]], [[0, N], [1, 0]],
  [[0, N], [1, -1]], [[0, N - 1], [1, -1]], [[0, N - 1], [1, -2]], [[0, N - 2], [1, -2]],
  [[0, N - 2], [1, -3]], [[0, 0], [1, -3]], [[0, 0], [0, 3]], [[0, N - 2], [0, 3]],
  [[0, N - 2], [0, 2]], [[0, N - 1], [0, 2]], [[0, N - 1], [0, 1]], [[0, N], [0, 1]],
]

function tagClip(side: 'left' | 'right', unit: string): string {
  const length = ([fraction, units]: [number, number]) => {
    if (units === 0) return fraction === 0 ? '0' : '100%'
    if (fraction === 0) return `calc(${unit} * ${units})`
    return `calc(100% - ${unit} * ${-units})`
  }
  const points = TAG_OUTLINE.map(([x, y]) => [side === 'left' ? x : [1 - x[0], -x[1]] as [number, number], y] as const)
  return `polygon(${points.map(([x, y]) => `${length(x)} ${length(y)}`).join(', ')})`
}

/** Interface tokens for the pixel-art style: a winter night, snow-white text, gold actions. */
export const pixelTheme: SiteTheme = {
  colors: {
    'page': INK.night0,
    'panel': INK.night1,
    'panel-raised': INK.night2,
    'line': INK.night3,
    'ink': INK.ink,
    'text': INK.snow0,
    'text-soft': INK.snow1,
    'text-muted': INK.snow2,
    'text-faint': INK.snow3,
    'accent': INK.gold2,
    'accent-strong': INK.gold3,
    'alert': INK.red1,
    'paper': CREAM,
    'paper-line': INK.kraft1,
    'pine': INK.pine2,
    'pine-shade': INK.pine0,
    'snow': INK.snow1,
    'snow-lip': INK.snow0,
    'snow-deep': INK.snow3,
    'snow-ink': INK.night1,
    'snow-ink-soft': INK.night3,
  },
  fonts: {
    wordmark: '"Jacquard 24", "Jersey 10", serif',
    display: '"Jersey 10", "Atkinson Hyperlegible Next", system-ui, sans-serif',
    label: '"Jersey 10", "Atkinson Hyperlegible Next", system-ui, sans-serif',
    body: '"Atkinson Hyperlegible Next", system-ui, -apple-system, "Segoe UI", sans-serif',
  },
  space: {
    'unit': '3px',
    'header-height': '4rem',
    'gap': '1rem',
    'measure': '68ch',
  },
  borders: {
    panel: frame(INK.ink, INK.night3, '#161c45', INK.night1),
    primary: frame(INK.ink, INK.gold3, INK.gold1, INK.gold2),
    paper: frame(INK.ink, '#fff8e6', INK.kraft2, CREAM),
  },
  tag: { notch: N, clip: tagClip },
}
