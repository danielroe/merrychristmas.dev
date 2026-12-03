import type { GiftDescription } from './description'
import type { TreeScene } from './scene'

/** A rectangle in world pixels. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** A gift drawn as filled vector paths, in world pixels. */
export interface GiftImage {
  width: number
  height: number
  paths: { color: string, d: string }[]
  /** Render with hard edges (`shape-rendering="crispEdges"`), as pixel art needs. */
  crisp: boolean
}

/**
 * Interface tokens: colours, type and spacing for the DOM and OG images.
 * Each key becomes a CSS custom property (`colors.page` is `--color-page`,
 * `fonts.body` is `--font-body`, `space.unit` is `--unit`, `borders.panel`
 * is `--border-panel`, a full `border-image` value). The tag's notch is
 * `--tag-notch`, and its outlines are `--clip-tag-left` and `--clip-tag-right`.
 */
export interface SiteTheme {
  colors: Record<'page' | 'panel' | 'panel-raised' | 'line' | 'ink' | 'text' | 'text-soft' | 'text-muted' | 'text-faint' | 'accent' | 'accent-strong' | 'alert' | 'paper' | 'paper-line' | 'pine' | 'pine-shade' | 'snow' | 'snow-lip' | 'snow-deep' | 'snow-ink' | 'snow-ink-soft', string>
  /** `wordmark` sets the site name only; `display` sets headings. */
  fonts: Record<'wordmark' | 'display' | 'label' | 'body', string>
  space: Record<'unit' | 'header-height' | 'gap' | 'measure', string>
  borders: Record<'panel' | 'primary' | 'paper', string>
  /** The paper of a gift tag. Its notch, at the end the string leaves from, is `notch` units deep. */
  tag: {
    notch: number
    /** The paper's outline as a CSS `clip-path`, with the notch at `side`, for a unit of `unit` (any CSS length). */
    clip: (side: 'left' | 'right', unit: string) => string
  }
}

/** The theme as CSS custom properties on `:root`, apart from the fonts, which `app/assets/css/fonts.css` sets. */
export function themeCss(theme: SiteTheme): string {
  const vars = [
    ...Object.entries(theme.colors).map(([k, v]) => `--color-${k}:${v}`),
    ...Object.entries(theme.space).map(([k, v]) => `--${k}:${v}`),
    ...Object.entries(theme.borders).map(([k, v]) => `--border-${k}:${v}`),
    `--tag-notch:calc(var(--unit) * ${theme.tag.notch})`,
    `--clip-tag-left:${theme.tag.clip('left', 'var(--unit)')}`,
    `--clip-tag-right:${theme.tag.clip('right', 'var(--unit)')}`,
  ]
  return `:root{${vars.join(';')}}`
}

/** Colours the canvas draws itself, on top of the rasterised tiles. */
export interface CanvasTheme {
  background: string
  snow: string
  sparkle: string
  hover: string
  selection: string
  outline: string
  flash: string
}

/** Draws one tree. Created once per {@link TreeScene}. */
export interface SceneRasteriser {
  /**
   * Draws the square of the world whose top-left corner is (`x0`, `y0`), at
   * `1 / step` of full size, into `out` (`size` by `size` RGBA pixels packed
   * little-endian). `step` is a whole number. With `gifts` false only the
   * tree, its lights and the ground are drawn. The star field is left out of
   * `clear`.
   */
  rasterise: (out: Uint32Array, x0: number, y0: number, size: number, step: number, gifts?: boolean, clear?: Rect) => void
  /** Whether a gift's image covers a point, relative to its top-left corner. */
  covers: (index: number, x: number, y: number) => boolean
  /** A gift's image as RGBA pixels packed like `rasterise`, one per world pixel, 0 where it is transparent. */
  giftPixels: (index: number) => { width: number, height: number, data: Uint32Array }
  /** Points that twinkle (tree lights), in world pixels, within a rectangle. A call may leave out some that later calls include. */
  lightsIn: (x0: number, y0: number, x1: number, y1: number) => { x: number, y: number }[]
}

/** What a row of the stats counts: the tree's lights, presents, ornaments, or the tree itself. */
export type StatIcon = 'light' | 'present' | 'ornament' | 'tree'

/**
 * Everything that decides how the tree and its gifts look. The canvas, the
 * gift page and the OG images reach the visual style only through this.
 */
export interface ArtRenderer {
  name: string
  canvas: CanvasTheme
  /** The size of a gift's image, in world pixels. */
  giftSize: (description: GiftDescription) => { width: number, height: number }
  /** The gift as vector paths, for SVG on the gift page and in OG images. */
  giftImage: (description: GiftDescription) => GiftImage
  /** The icon for a row of the stats, drawn as the scene draws what it counts. */
  statIcon: (icon: StatIcon) => GiftImage
  /** The picture shown where an avatar would be for an anonymous gift, which is from Santa. */
  santaImage: () => GiftImage
  createRasteriser: (scene: TreeScene) => SceneRasteriser
  /**
   * Part of a scene as vector paths, for OG images. `area` is in world
   * pixels; `detail` is roughly how many world pixels one image unit covers.
   * The star field is left out of `clear`, also in world pixels.
   */
  sceneImage: (scene: TreeScene, area: { x: number, y: number, width: number, height: number }, detail: number, clear?: Rect) => GiftImage
}
