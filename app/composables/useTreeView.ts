import type { TreeSnapshot, TreeStats } from '#shared/types/gift'
import type { SnapshotChanges } from '#shared/utils/art/snapshot'
import { KIND_ORNAMENT, TreeScene } from '#shared/utils/art/scene'
import { hashString as hashSeed, mix32 } from '#shared/utils/art/random'
import { farLevelFor, farLevels } from '#shared/utils/art/far'
import type { FarLevels } from '#shared/utils/art/far'
import { artRenderer } from '#shared/utils/art/style'
import { branchHalfWidth, treeLayout } from '#shared/utils/art/layout'
import type { TreeLayout } from '#shared/utils/art/layout'
import { getStarGlow, STAR_GLOW_MAX } from '#shared/utils/star'

/** Zoom steps, in device pixels per art pixel. Below 1 the scene is drawn at a coarser level of detail. */
const ZOOMS = [1 / 32, 1 / 24, 1 / 16, 1 / 12, 1 / 8, 1 / 6, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 6, 8, 12, 16]
/** Every scale the tree is drawn at, so art pixels stay whole: one over a whole number, or a whole number. */
const SCALES = [...Array.from({ length: 31 }, (_, i) => 1 / (32 - i)), ...Array.from({ length: 16 }, (_, i) => i + 1)]
const MIN_SCALE = SCALES[0]!
const MAX_SCALE = SCALES.at(-1)!
/** Doublings of the zoom per pixel of trackpad scroll, and per unit of a pinch sent as a wheel event with Ctrl. */
const SCROLL_ZOOM = 1 / 300
const PINCH_ZOOM = 1 / 100
/** The fastest continuous zoom, in doublings per second, so a trackpad's inertia never runs on for several levels. */
const MAX_ZOOM_RATE = 4
/** Longest gap between two taps or clicks that zoom in, and how far apart they may land, in CSS pixels. */
const DOUBLE_TAP_MS = 350
const DOUBLE_TAP_PX = 16

/** The scale one step of the buttons' ladder in (`by` 1) or out (`by` -1) from `scale`. */
function stepFrom(scale: number, by: number): number {
  if (by > 0) return ZOOMS.find(z => z > scale * 1.0001) ?? MAX_SCALE
  return ZOOMS.findLast(z => z < scale / 1.0001) ?? MIN_SCALE
}

/**
 * The whole-tree view's scale at or just under `scale`, where it falls
 * between two whole-pixel scales. Below 1 it is one over a multiple of
 * 1/64, so the scene is drawn straight at that size in whole device pixels.
 * Above 1 it is a whole number of sixteenths, so a tile is a whole number of
 * device pixels wide.
 */
export function fillScale(scale: number): number {
  return scale < 1 ? 64 / Math.ceil(64 / scale) : Math.floor(scale * 16) / 16
}

function isWholeScale(scale: number): boolean {
  return SCALES.some(s => Math.abs(s - scale) < 1e-9)
}

/** The drawn scale nearest to `scale`, measured in doublings, or `also` when that is nearer. */
function snapScale(scale: number, also?: number): number {
  let best = SCALES[0]!
  for (const s of also === undefined ? SCALES : [...SCALES, also]) {
    if (Math.abs(Math.log2(s / scale)) < Math.abs(Math.log2(best / scale))) best = s
  }
  return best
}

/** A Safari gesture event, which carries the pinch's scale since it began. */
interface PinchGesture extends UIEvent {
  scale: number
  clientX: number
  clientY: number
}
const TILE = 256
const MAX_TILES = 192
const FRAME_BUDGET_MS = 7
const READABLE_CSS_SCALE = 2
/** CSS pixels per art pixel at which the tree shows a gift it is asked to focus. */
const FOCUS_CSS_SCALE = 4
const LEVEL_FADE_MS = 320
/** Gift images made in one frame after the first, so a zoom into new gifts never stalls a frame. */
const SPRITE_BUDGET = 400
const DISSOLVE_MS = 480
const DISSOLVE_STEPS = 8

/** Masks for each step of the tile dissolve: noise biased so the top fills first. */
function settleMasks(): HTMLCanvasElement[] {
  const threshold = new Float32Array(TILE * TILE)
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      threshold[y * TILE + x] = 0.55 * (mix32(x * 7919 + y * 104_729) / 4294967296) + 0.45 * (y / TILE)
    }
  }
  return Array.from({ length: DISSOLVE_STEPS }, (_, i) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: TILE, height: TILE })
    const ctx = canvas.getContext('2d')!
    const image = ctx.createImageData(TILE, TILE)
    const limit = (i + 1) / (DISSOLVE_STEPS + 1)
    for (let p = 0; p < threshold.length; p++) {
      if (threshold[p]! < limit) image.data[p * 4 + 3] = 255
    }
    ctx.putImageData(image, 0, 0)
    return canvas
  })
}
const MAX_STARS_PER_CHECK = 3
const STAR_MS = 1400
/** How often the lights twinkle, in milliseconds. */
const TWINKLE_MS = 650
/** The longest the star's rays get, in screen pixel blocks, however far the view is zoomed in. */
const STAR_RAY_MAX_UNITS = 5
/** The shortest time between two frames that only move the snow. */
const SNOW_FRAME_MS = 1000 / 30
/** How long before the next snow frame is due its animation frame is asked for, so it lands on the display's next refresh. */
const SNOW_FRAME_LEAD_MS = 12
/** How long the scene stays unchanged before the snow is drawn over a kept copy of it rather than over the scene drawn again. */
const SCENE_STILL_MS = 250
/** How long the canvas keeps one size before a resize counts as finished. */
const RESIZE_SETTLE_MS = 150
/** How long after a resize newly drawn tiles appear at once instead of settling in. */
const RESIZE_STILL_MS = 1000

const THEME = artRenderer.canvas

/** What selected a gift. `revert` puts back the selection a double click or tap replaced. */
export type TreeSelectSource = 'pointer' | 'keyboard' | 'focus' | 'revert'

export interface TreeViewCallbacks {
  onHover: (index: number) => void
  /** Whether the mouse is over the star, with no gift under it. */
  onStarHover?: (hovered: boolean) => void
  /** The star was clicked or tapped. */
  onStarActivate?: () => void
  onSelect: (index: number, source: TreeSelectSource) => void
  onActivate: (index: number) => void
  onCamera: () => void
  onReady: (info: { buildMs: number, firstFrameMs: number }) => void
  /** Whether some gifts in view are left out to keep the others readable. */
  onThinned: (thinned: boolean) => void
  /** Rectangles over the canvas, in CSS pixels relative to it, that the whole-tree view keeps the star, the trunk and most of the pile out of. */
  keepClear?: () => { x: number, y: number, width: number, height: number }[]
  /** Rectangles the whole-tree view also treats as `keepClear` when its scale is in the far view, which may leave gifts out. */
  keepClearThinned?: () => { x: number, y: number, width: number, height: number }[]
  /** Rectangles over the canvas, in CSS pixels relative to it, that the whole-tree view keeps all of the tree out of. */
  keepOut?: () => { x: number, y: number, width: number, height: number }[]
}

/** A refreshed tree and how it differs from the one before. */
export interface ParsedTree extends SnapshotChanges {
  snapshot: TreeSnapshot
}

type ParsedMessage
  = | ({ type: 'parsed', request: number, stats: TreeStats, presents: string, ornaments: string } & SnapshotChanges)
    | { type: 'parsed', request: number, error: true }

interface DrawnGifts {
  index: number[]
  x: number[]
  y: number[]
  scale: number
}

interface PixelBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** A screen-sized canvas whose pixels are written directly, with the box that holds anything drawn. */
interface PixelLayer {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  pixels: Uint32Array
  image: ImageData
  box: PixelBox | null
  /** The box last put on the canvas. */
  shown: PixelBox | null
}

interface GiftLayers {
  key: string
  common: PixelLayer
  changing: PixelLayer
  drawn: DrawnGifts
  drawnCommon: DrawnGifts
  /** False while some gifts were left out because their images were not made yet. */
  ready: boolean
}

/** Copies a sprite's opaque pixels into a layer at (x, y), each one `d` by `d` pixels. */
function blitScaled(layer: PixelLayer, sprite: { width: number, height: number, data: Uint32Array }, x: number, y: number, d: number) {
  const stride = layer.canvas.width
  const rows = layer.canvas.height
  const x0 = Math.max(0, x)
  const y0 = Math.max(0, y)
  const x1 = Math.min(stride, x + sprite.width * d)
  const y1 = Math.min(rows, y + sprite.height * d)
  if (x0 >= x1 || y0 >= y1) return
  const { pixels } = layer
  const { data, width } = sprite
  for (let py = y0; py < y1; py++) {
    const row = ((py - y) / d | 0) * width
    const out = py * stride
    for (let px = x0; px < x1; px++) {
      const c = data[row + ((px - x) / d | 0)]!
      if (c !== 0) pixels[out + px] = c
    }
  }
  const box = layer.box
  if (!box) layer.box = { x0, y0, x1, y1 }
  else {
    if (x0 < box.x0) box.x0 = x0
    if (y0 < box.y0) box.y0 = y0
    if (x1 > box.x1) box.x1 = x1
    if (y1 > box.y1) box.y1 = y1
  }
}

interface Tile {
  image: HTMLCanvasElement | ImageBitmap
  used: number
  /** When the tile arrived, for the dissolve it settles in with. */
  arrived: number
}

interface Backdrop {
  image: HTMLCanvasElement | ImageBitmap
  x: number
  y: number
  step: number
  generation: number
  /** The counts of presents and ornaments the tree was sized for, as `<presents>x<ornaments>`. */
  sizedFor: string
}

interface CssBox {
  x: number
  y: number
  width: number
  height: number
}

/** Where the backdrop was last drawn on screen, in device pixels. */
interface BackdropRect {
  x0: number
  y0: number
  x1: number
  y1: number
  step: number
}

function countsKey(presents: number, ornaments: number, fresh: number): string {
  return `${presents}x${ornaments}x${fresh}`
}

interface TileRequest {
  key: string
  step: number
  tx: number
  ty: number
  gifts: boolean
}

function createTileWorker(): Worker | null {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return null
  try {
    return new Worker(new URL('./tree-tiles.worker.ts', import.meta.url), { type: 'module' })
  }
  catch {
    return null
  }
}

interface Flake {
  x: number
  y: number
  speed: number
  phase: number
  size: number
  near: boolean
}

/** How far each layer of snow moves with a pan, relative to the tree. */
const SNOW_PARALLAX = { far: 0.3, near: 1.5 }
/** The largest near flake, as a multiple of its size in the whole-tree view. */
const NEAR_FLAKE_MAX = 3

declare global {
  interface Window {
    __TREE_PERF__?: { frames: number[], marks?: Record<string, number>, backdropFor?: string, fades?: number, views?: { scale: number, selected: number, x: number, y: number, origin: { x: number, y: number } }[], ready?: { buildMs: number, firstFrameMs: number }, stars?: number, backdropCovered?: boolean, settling?: number, rebuilds?: number, settledUnderYielded?: boolean, thinned?: boolean, fit?: CssBox & { star?: CssBox, trunk?: CssBox, pile?: CssBox }, snow?: { grow: number, near: number, farX: number[], nearX: number[], drawn?: [number, number, number][], gifts?: { x: number, y: number, width: number, height: number }[] } }
  }
}

/** Records when a step of the first paint first happens, in milliseconds since navigation, while a test is measuring. */
export function treeMark(name: string) {
  const perf = typeof window === 'undefined' ? undefined : window.__TREE_PERF__
  if (!perf) return
  perf.marks ??= {}
  perf.marks[name] ??= performance.now()
}

function tileKey(step: number, tx: number, ty: number, gifts: boolean): string {
  return `${gifts ? 'g' : 'b'}${step}:${tx}:${ty}`
}

/** Art pixels per tile pixel: the level of detail a zoom step is drawn at. Whole, except at an in-between scale of the whole-tree view. */
function stepOf(scale: number): number {
  return scale >= 1 ? 1 : Math.round(64 / scale) / 64
}

class TreeEngine {
  scene: TreeScene | null = null
  /** Where the scene is drawn: straight onto the page's canvas while it changes from frame to frame, and into `sceneCanvas` otherwise. */
  private ctx: CanvasRenderingContext2D
  private width = 1
  private height = 1
  private dpr = 1
  private s = 1
  private cx = 0
  private cy = 0
  private tiles = new Map<string, Tile>()
  private readonly buffer = new Uint32Array(TILE * TILE)
  private readonly image = new ImageData(new Uint8ClampedArray(this.buffer.buffer), TILE, TILE)
  hovered = -1
  selected = -1
  private flashUntil = 0
  motion = false
  private flakes: Flake[] = []
  private raf = 0
  private lastFrame = 0
  private dataAt = 0
  private buildMs = 0
  private readyReported = false
  private readonly pointers = new Map<number, { x: number, y: number }>()
  private pinchDistance = 0
  private dragStart: { x: number, y: number, t: number, moved: boolean } | null = null
  private wheelAccumulator = 0
  private readonly resizeObserver: ResizeObserver
  private readonly cleanups: (() => void)[] = []
  private workerReady = false
  private generation = 0
  private wanted: TileRequest[] = []
  private lastWanted = ''
  private far: FarLevels | null = null
  private farLevel = -1
  private levelFade: { from: number, to: number, start: number } | null = null
  private drawn: DrawnGifts = { index: [], x: [], y: [], scale: 1 }
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
  /** The canvas on the page. */
  private readonly screen: CanvasRenderingContext2D
  /** Holds the scene without the snow and the stars, so frames that only move them copy it instead of drawing it again. */
  private readonly sceneCanvas = document.createElement('canvas')
  private readonly sceneContext: CanvasRenderingContext2D
  private sceneDirty = true
  /** Whether `sceneCanvas` is behind what the page's canvas shows. */
  private sceneStale = true
  private sceneChangedAt = -Infinity
  private twinkleTick = 0
  /** The snowflakes on screen, as `[x, y, size]`, while nothing else covers the scene. */
  private shownFlakes: [number, number, number][] | null = null
  private snowTimer: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly canvas: HTMLCanvasElement, private readonly callbacks: TreeViewCallbacks, private readonly worker: Worker | null) {
    treeMark('engine')
    this.sceneContext = this.sceneCanvas.getContext('2d', { alpha: false })!
    this.screen = canvas.getContext('2d', { alpha: false })!
    this.ctx = this.screen
    this.screen.fillStyle = THEME.background
    this.screen.fillRect(0, 0, canvas.width, canvas.height)
    this.resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0]!
      const box = entry.devicePixelContentBoxSize?.[0]
      this.dpr = box && entry.contentRect.width > 0 ? box.inlineSize / entry.contentRect.width : window.devicePixelRatio || 1
      const w = box ? box.inlineSize : Math.round(entry.contentRect.width * this.dpr)
      const h = box ? box.blockSize : Math.round(entry.contentRect.height * this.dpr)
      const same = Math.max(1, w) === this.width && Math.max(1, h) === this.height
      const reframe = !this.sized || (this.measured && !this.moved && !same)
      const drawn = this.readyReported && !reframe
      this.sized = true
      this.measured = false
      if (drawn) {
        if (!same) this.resizeDrawn(w, h)
        return
      }
      this.size(w, h)
      if (reframe && this.openedOn !== -1 && !this.moved) this.openOnGift()
      else if (reframe && this.layout) this.fit()
      this.request()
    })
    this.resizeObserver.observe(canvas)
    this.listen(canvas, 'pointerdown', e => this.pointerDown(e as PointerEvent))
    this.listen(canvas, 'pointermove', e => this.pointerMove(e as PointerEvent))
    this.listen(canvas, 'pointerup', e => this.pointerUp(e as PointerEvent))
    this.listen(canvas, 'pointercancel', e => this.pointerUp(e as PointerEvent, true))
    this.listen(canvas, 'pointerleave', (e) => {
      if ((e as PointerEvent).pointerType !== 'mouse') return
      this.setHover(-1)
      this.setStarHover(false)
    })
    this.listen(canvas, 'wheel', e => this.wheel(e as WheelEvent), { passive: false })
    this.listen(canvas, 'gesturestart', e => this.gesture(e as PinchGesture, 'start'), { passive: false })
    this.listen(canvas, 'gesturechange', e => this.gesture(e as PinchGesture, 'change'), { passive: false })
    this.listen(canvas, 'gestureend', e => this.gesture(e as PinchGesture, 'end'), { passive: false })
    this.listen(document, 'visibilitychange', () => this.request())
    this.worker?.addEventListener('message', e => this.onWorkerMessage(e.data))
  }

  private listen(target: EventTarget, type: string, handler: (e: Event) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, handler, options)
    this.cleanups.push(() => target.removeEventListener(type, handler, options))
  }

  destroy() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.resizeTimer)
    clearTimeout(this.snowTimer)
    clearTimeout(this.thinnedTimer)
    clearTimeout(this.deferred?.timer)
    this.resizeObserver.disconnect()
    for (const cleanup of this.cleanups) cleanup()
    this.worker?.terminate()
    for (const resolve of this.parsing.values()) resolve(null)
    this.parsing.clear()
    this.clearTiles()
  }

  private clearTiles() {
    for (const tile of [...this.tiles.values(), ...(this.staleTiles?.values() ?? [])]) {
      if ('close' in tile.image) tile.image.close()
    }
    this.tiles.clear()
    this.staleTiles = null
  }

  private onWorkerMessage(data: { type: 'tile', generation: number, key: string, bitmap: ImageBitmap } | { type: 'ready' | 'planned', generation: number } | { type: 'backdrop', generation: number, bitmap: ImageBitmap, x: number, y: number, step: number } | ParsedMessage) {
    if (data.type === 'parsed') {
      const resolve = this.parsing.get(data.request)
      this.parsing.delete(data.request)
      if (!resolve) return
      if ('error' in data) resolve(null)
      else {
        const split = (ids: string) => (ids ? ids.split(',') : [])
        resolve({ snapshot: { stats: data.stats, presents: split(data.presents), ornaments: split(data.ornaments) }, added: data.added, removed: data.removed })
      }
      return
    }
    if (data.generation !== this.generation) {
      if ('bitmap' in data) data.bitmap.close()
      return
    }
    if (data.type === 'planned') {
      this.plannedReceived = true
      this.flushDeferred()
      return
    }
    if (data.type === 'backdrop') {
      if (this.backdrop && 'close' in this.backdrop.image) this.backdrop.image.close()
      this.backdrop = { image: data.bitmap, x: data.x, y: data.y, step: data.step, generation: data.generation, sizedFor: this.sizedFor }
      treeMark('backdrop')
      this.request()
      return
    }
    if (data.type === 'ready') {
      this.workerReady = true
      treeMark('worker')
      this.lastWanted = ''
      this.request()
      return
    }
    if (data.type !== 'tile') return
    treeMark('tile')
    this.store(data.key, data.bitmap)
    this.request()
  }

  /**
   * Replaces the gifts after a refresh, keeping the camera, the selection and
   * the old tiles on screen until their replacements are drawn.
   */
  updateData(snapshot: TreeSnapshot) {
    const selected = this.selected === -1 ? undefined : this.scene?.ids[this.selected]
    const hovered = this.hovered === -1 ? undefined : this.scene?.ids[this.hovered]
    for (const tile of this.staleTiles?.values() ?? []) {
      if ('close' in tile.image) tile.image.close()
    }
    this.staleTiles = this.tiles
    this.tiles = new Map()
    this.rebuild(snapshot)
    this.farLevel = -2
    this.updateLevel()
    const s = selected ? this.scene!.indexOf(selected) : -1
    if (s !== this.selected) this.select(s, 'focus')
    const h = hovered ? this.scene!.indexOf(hovered) : -1
    if (h !== this.hovered) this.setHover(h)
    this.changed()
  }

  private staleTiles: Map<string, Tile> | null = null
  private readonly parsing = new Map<number, (result: ParsedTree | null) => void>()
  private parseRequest = 0

  /**
   * Parses a refreshed tree in the worker and compares it there with the last
   * one drawn or parsed. Resolves to null when there is no worker or the text
   * is not a tree.
   */
  parseSnapshot(text: string): Promise<ParsedTree | null> {
    if (!this.worker) return Promise.resolve(null)
    const request = ++this.parseRequest
    return new Promise((resolve) => {
      this.parsing.set(request, resolve)
      this.worker!.postMessage({ type: 'parse', request, text })
    })
  }

  private rebuild(snapshot: TreeSnapshot, keepGeneration = false) {
    const perf = window.__TREE_PERF__
    if (perf) perf.rebuilds = (perf.rebuilds ?? 0) + 1
    if (!keepGeneration) this.generation++
    this.sizedFor = `${snapshot.presents.length}x${snapshot.ornaments.length}`
    this.planned = null
    this.workerReady = false
    this.lastWanted = ''
    const newThisChristmas = snapshot.stats.newThisChristmas
    this.worker?.postMessage({ type: 'scene', generation: this.generation, presents: snapshot.presents, ornaments: snapshot.ornaments, newThisChristmas, tile: TILE })
    this.scene = new TreeScene(snapshot.presents, snapshot.ornaments, artRenderer, { newThisChristmas })
    this.far = farLevels(this.scene)
    this.spriteMade = new Uint8Array(this.scene.size)
    this.warmSprites(this.generation)
    this.giftLayers = null
    this.levelFade = null
  }

  private planned: { key: string, layout: TreeLayout } | null = null
  private sizedFor = ''
  /** Whether the camera has moved since it last showed the whole tree. */
  private moved = false
  private sized = false

  /** The layout being drawn, or the one expected while the gifts are still on their way. */
  get layout(): TreeLayout | null {
    return this.scene?.layout ?? this.planned?.layout ?? null
  }

  /**
   * Starts drawing the backdrop of the whole tree for the counts the page
   * expects, before the gifts arrive. `setData` keeps it when the gifts
   * match those counts and replaces it otherwise.
   */
  prepare(stats: TreeStats) {
    if (this.scene || !this.worker) return
    this.generation++
    this.sizedFor = `${stats.presents}x${stats.ornaments}`
    this.plannedReceived = false
    this.planned = { key: countsKey(stats.presents, stats.ornaments, stats.newThisChristmas), layout: treeLayout(stats.presents, stats.ornaments) }
    this.glow = getStarGlow(stats.presents, stats.ornaments)
    this.worker.postMessage({ type: 'layout', generation: this.generation, presents: stats.presents, ornaments: stats.ornaments, newThisChristmas: stats.newThisChristmas })
    this.measure()
    this.fit()
  }

  private plannedReceived = false
  private deferred: { snapshot: TreeSnapshot, focus?: string, timer: ReturnType<typeof setTimeout> } | null = null

  private flushDeferred() {
    const deferred = this.deferred
    if (!deferred) return
    clearTimeout(deferred.timer)
    this.deferred = null
    this.plannedReceived = true
    this.setData(deferred.snapshot, deferred.focus)
  }

  /**
   * Shows a tree for the first time. With `focus`, the first frame is
   * already centred on that gift, zoomed in and selected, when it is on the
   * tree.
   */
  setData(snapshot: TreeSnapshot, focus?: string) {
    // Messages posted to a worker that is still starting are handed over by a task on this thread, so
    // building the scene here first would hold the backdrop back until the build ends.
    if (this.planned && !this.plannedReceived) {
      if (this.deferred) clearTimeout(this.deferred.timer)
      this.deferred = { snapshot, focus, timer: setTimeout(() => this.flushDeferred(), 200) }
      return
    }
    this.plannedReceived = true
    this.glow = getStarGlow(snapshot.presents.length, snapshot.ornaments.length)
    this.dataAt = performance.now()
    treeMark('data')
    this.clearTiles()
    const keep = this.planned?.key === countsKey(snapshot.presents.length, snapshot.ornaments.length, snapshot.stats.newThisChristmas)
    if (!keep) {
      this.backdrop = null
      this.lastBackdrop = ''
    }
    this.rebuild(snapshot, keep)
    this.buildMs = performance.now() - this.dataAt
    treeMark('scene')
    this.farLevel = -2
    this.hovered = -1
    this.selected = -1
    this.readyReported = false
    this.opening = focus ? this.scene!.indexOf(focus) : -1
    this.openedOn = this.opening
    this.measure()
    if (this.opening !== -1) {
      this.openOnGift()
      this.select(this.opening, 'focus')
    }
    else if (keep && this.moved) {
      this.changed()
      this.requestBackdrop()
    }
    else {
      this.fit()
    }
  }

  /** The gift the first frame opens on, until that frame is drawn. */
  private opening = -1

  private openOnGift() {
    this.fit(false)
    this.s = 1
    this.farLevel = -2
    this.centreOn(this.openedOn, FOCUS_CSS_SCALE)
    this.requestBackdrop()
  }

  /** Takes the canvas size from its layout box until the resize observer reports it. */
  private measure() {
    if (this.sized) return
    const box = this.canvas.getBoundingClientRect()
    if (box.width <= 0 || box.height <= 0) return
    this.dpr = window.devicePixelRatio || 1
    this.sized = true
    this.measured = true
    this.size(Math.round(box.width * this.dpr), Math.round(box.height * this.dpr))
  }

  /** Whether the size came from the layout box, so the resize observer's first report may still correct it. */
  private measured = false
  /** The gift the camera opened on, until the camera moves. */
  private openedOn = -1

  private resizedAt = -Infinity
  private resizeTimer: ReturnType<typeof setTimeout> | undefined
  private resizeFrom: { width: number, height: number } | null = null

  /**
   * Redraws from cache at once on resize, keeping the top and horizontal centre, so no frame is
   * blank. Snow, backdrop and refit wait until resizing stops.
   */
  private resizeDrawn(w: number, h: number) {
    const s = this.scale
    this.resizeFrom ??= { width: this.width, height: this.height }
    this.cy += (Math.max(1, h) - this.height) / (2 * s)
    const flakes = this.flakes
    this.size(w, h)
    this.flakes = flakes
    this.resizedAt = performance.now()
    this.sceneDirty = true
    cancelAnimationFrame(this.raf)
    this.frame(performance.now())
    this.callbacks.onCamera()
    clearTimeout(this.resizeTimer)
    this.resizeTimer = setTimeout(() => this.resizeSettled(), RESIZE_SETTLE_MS)
  }

  private resizeSettled() {
    const from = this.resizeFrom
    this.resizeFrom = null
    if (!from) return
    const cssArea = (w: number, h: number) => (w / this.dpr) * (h / this.dpr)
    if (Math.abs(cssArea(this.width, this.height) / cssArea(from.width, from.height) - 1) > 0.25) this.seedSnow()
    const turned = from.width !== this.width || Math.abs(this.height / from.height - 1) > 0.15
    if (turned && !this.moved && this.layout) this.fit()
    else this.requestBackdrop(true)
    this.request()
  }

  private size(w: number, h: number) {
    this.width = Math.max(1, w)
    this.height = Math.max(1, h)
    this.canvas.width = this.width
    this.canvas.height = this.height
    this.sceneCanvas.width = this.width
    this.sceneCanvas.height = this.height
    this.sceneStale = true
    this.shownFlakes = null
    this.screen.fillStyle = THEME.background
    this.screen.fillRect(0, 0, this.width, this.height)
    this.seedSnow()
  }

  get scale() {
    return this.s
  }

  /** Whether a pointer is pressed on the tree. */
  get held(): boolean {
    return this.pointers.size > 0
  }

  get canZoomIn() {
    return this.s < MAX_SCALE
  }

  get canZoomOut() {
    return this.s > MIN_SCALE
  }

  /** Zoom as a step of the buttons' ladder, from 1 (furthest out) to the number of steps. */
  get zoomStep() {
    return { step: Math.max(1, ZOOMS.filter(z => z <= this.s + 1e-9).length), of: ZOOMS.length }
  }

  /**
   * Fits the star, trunk and pile in the view with a small margin.
   * `callbacks.keepClear` rectangles may cover the outer branches, never the
   * star, the trunk's foot or more than a quarter of the pile;
   * `callbacks.keepOut` ones cover none of it, and in the far view
   * `callbacks.keepClearThinned` ones are kept clear too.
   */
  fit(backdrop = true) {
    const layout = this.layout
    if (!layout) return
    const b = layout.bounds
    const half = Math.max(layout.pileRadius, layout.tiers.at(-1)!.half)
    const tree = { minX: -half, maxX: half, minY: -layout.starRadius * 2, maxY: layout.groundY + layout.pileDepth + 4 }
    const branches = layout.tiers.at(-1)!.half
    const star = { minX: -layout.starRadius, maxX: layout.starRadius, minY: -layout.starRadius * 2, maxY: layout.starRadius }
    const trunk = { minX: -layout.trunkWidth / 2, maxX: layout.trunkWidth / 2, minY: layout.groundY - layout.trunkHeight, maxY: layout.groundY }
    const pile = { minX: -layout.pileRadius, maxX: layout.pileRadius, minY: layout.groundY - layout.pileHeight - 12, maxY: tree.maxY }
    const rects = (list?: () => { x: number, y: number, width: number, height: number }[]) => (list?.() ?? []).map(r => ({ x0: r.x * this.dpr, y0: r.y * this.dpr, x1: (r.x + r.width) * this.dpr, y1: (r.y + r.height) * this.dpr }))
    const always = rects(this.callbacks.keepClear)
    const thinned = rects(this.callbacks.keepClearThinned)
    let clear = always
    const out = rects(this.callbacks.keepOut)
    const margin = 8 * this.dpr
    type Box = typeof tree
    const cx = (b.minX + b.maxX) / 2
    const overlap = (box: Box, s: number, top: number, r: { x0: number, y0: number, x1: number, y1: number }) => {
      const ox = Math.round(this.width / 2 - cx * s)
      const oy = Math.round(top - tree.minY * s)
      const w = Math.min(r.x1, ox + box.maxX * s) - Math.max(r.x0, ox + box.minX * s)
      const h = Math.min(r.y1, oy + box.maxY * s) - Math.max(r.y0, oy + box.minY * s)
      return w > 0 && h > 0 ? w * h : 0
    }
    const fits = (s: number, top: number) => {
      if (out.some(r => overlap(tree, s, top, r) > 0)) return false
      if (clear.some(r => overlap(star, s, top, r) > 0 || overlap(trunk, s, top, r) > 0)) return false
      const beside = [{ x0: -Infinity, y0: -Infinity, x1: margin, y1: Infinity }, { x0: this.width - margin, y0: -Infinity, x1: Infinity, y1: Infinity }]
      const hidden = [...clear, ...beside].reduce((sum, r) => sum + overlap(pile, s, top, r), 0)
      return hidden <= (pile.maxX - pile.minX) * (pile.maxY - pile.minY) * s * s * 0.25
    }
    /** Where the tree's top goes at scale `s`, or undefined when it does not fit. */
    const placed = (s: number) => {
      const height = (tree.maxY - tree.minY) * s
      if (branches * 2 * s > this.width - margin * 2 || height > this.height - margin * 2) return undefined
      const centred = (this.height - height) / 2
      const lowest = this.height - margin - height
      const tops = [centred, margin, lowest, ...[...clear, ...out].flatMap(r => [r.y1 + margin, r.y0 - margin - height])]
        .filter(t => t >= margin - 0.5 && t <= lowest + 0.5)
        .sort((a, c) => Math.abs(a - centred) - Math.abs(c - centred))
      return tops.find(t => fits(s, t))
    }
    const largest = () => {
      for (let k = SCALES.length - 1; k >= 0; k--) {
        const found = placed(SCALES[k]!)
        if (found === undefined) continue
        const larger = SCALES[k + 1]
        if (larger !== undefined) {
          let lo = SCALES[k]!
          let hi = larger
          for (let i = 0; i < 24; i++) {
            const mid = Math.sqrt(lo * hi)
            if (placed(fillScale(mid)) === undefined) hi = mid
            else lo = mid
          }
          const filled = fillScale(lo)
          const at = filled > SCALES[k]! ? placed(filled) : undefined
          if (at !== undefined) return { scale: filled, top: at }
        }
        return { scale: SCALES[k]!, top: found }
      }
      return { scale: MIN_SCALE, top: (this.height - (tree.maxY - tree.minY) * MIN_SCALE) / 2 }
    }
    let fitted = largest()
    if (thinned.length > 0 && farLevelFor(fitted.scale, this.readable) >= 1) {
      clear = [...always, ...thinned]
      fitted = largest()
    }
    const { scale, top } = fitted
    this.s = scale
    this.fitScale = scale
    this.moved = false
    this.cx = (b.minX + b.maxX) / 2
    this.cy = tree.minY + (this.height / 2 - top) / scale
    this.changed()
    if (backdrop) this.requestBackdrop()
    const perf = window.__TREE_PERF__
    if (perf && this.scene) {
      const css = (box: Box) => {
        const tl = this.toScreen(box.minX, box.minY)
        const br = this.toScreen(box.maxX, box.maxY)
        return { x: tl.x / this.dpr, y: tl.y / this.dpr, width: (br.x - tl.x) / this.dpr, height: (br.y - tl.y) / this.dpr }
      }
      perf.fit = { ...css(tree), star: css(star), trunk: css(trunk), pile: css(pile) }
    }
  }

  private backdrop: Backdrop | null = null
  private fitScale = 1

  private lastBackdrop = ''

  /**
   * Asks for the sky, ground and bare tree of the view in one image, so the
   * first frame shows the backdrop complete instead of tile by tile. With
   * `margin`, it reaches a quarter of the view beyond each edge, for panning.
   */
  private requestBackdrop(margin = false) {
    if (!this.layout || this.width < 2) return
    const s = this.scale
    const step = stepOf(s)
    const marginX = margin ? (this.width / s) * 0.25 : 0
    const marginY = margin ? (this.height / s) * 0.25 : 0
    const x = Math.floor((this.cx - this.width / (2 * s) - marginX) / step) * step - step
    const y = Math.floor((this.cy - this.height / (2 * s) - marginY) / step) * step - step
    const width = Math.ceil((this.width / s + marginX * 2) / step) + 3
    const height = Math.ceil((this.height / s + marginY * 2) / step) + 3
    const key = `${this.generation}:${x},${y},${width},${height},${step}`
    if (key === this.lastBackdrop) return
    treeMark('backdropRequested')
    this.lastBackdrop = key
    if (this.worker) {
      this.worker.postMessage({ type: 'backdrop', generation: this.generation, x, y, width, height, step })
      return
    }
    if (!this.scene) return
    const pixels = this.scene.rasteriseRect(x, y, width, height, step, false)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), width, height), 0, 0)
    this.backdrop = { image: canvas, x, y, step, generation: this.generation, sizedFor: this.sizedFor }
  }

  zoomBy(steps: number) {
    let next = this.s
    for (let i = 0; i < Math.abs(steps); i++) next = stepFrom(next, Math.sign(steps))
    if (this.selected !== -1 && this.isVisible(this.selected)) {
      const c = this.scene!.centreOf(this.selected)
      const p = this.toScreen(c.x, c.y)
      this.zoomAt(next, p.x, p.y)
    }
    else {
      this.zoomAt(next, this.width / 2, this.height / 2)
    }
  }

  private zoomAt(scale: number, sx: number, sy: number, smooth = false) {
    if (!smooth) this.smoothAt = 0
    const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale))
    if (next === this.s) return
    const s = this.scale
    const wx = this.cx + (sx - this.width / 2) / s
    const wy = this.cy + (sy - this.height / 2) / s
    this.s = next
    const s2 = this.scale
    this.cx = wx - (sx - this.width / 2) / s2
    this.cy = wy - (sy - this.height / 2) / s2
    this.moved = true
    this.changed()
  }

  /** Pans by CSS pixels: a positive `dx` moves the view right, so the tree moves left. */
  panByCss(dx: number, dy: number) {
    this.panBy(dx * this.dpr, dy * this.dpr)
  }

  panBy(dx: number, dy: number) {
    this.cx += dx / this.scale
    this.cy += dy / this.scale
    this.moved = true
    this.changed()
  }

  centreOn(index: number, minCssScale = 0) {
    if (!this.scene) return
    const wanted = minCssScale * this.dpr
    if (this.s < wanted) this.s = ZOOMS.find(z => z >= wanted) ?? MAX_SCALE
    else if (!isWholeScale(this.s)) this.s = Math.max(ZOOMS.findLast(z => z < this.s) ?? MIN_SCALE, ZOOMS.find(z => z >= wanted) ?? MAX_SCALE)
    const c = this.scene.centreOf(index)
    this.cx = c.x
    this.cy = c.y
    this.changed()
  }

  focusGift(id: string): boolean {
    this.flushDeferred()
    if (!this.scene) return false
    const index = this.scene.indexOf(id)
    if (index === -1) return false
    this.centreOn(index, FOCUS_CSS_SCALE)
    this.select(index, 'focus')
    this.flashUntil = performance.now() + 2400
    return true
  }

  select(index: number, source: TreeSelectSource) {
    this.selected = index
    this.callbacks.onSelect(index, source)
    this.request()
  }

  private setHover(index: number) {
    if (index === this.hovered) return
    this.hovered = index
    this.canvas.style.cursor = this.idleCursor()
    this.callbacks.onHover(index)
    this.request()
  }

  private starHovered = false

  private setStarHover(hovered: boolean) {
    if (hovered === this.starHovered) return
    this.starHovered = hovered
    this.canvas.style.cursor = this.idleCursor()
    this.callbacks.onStarHover?.(hovered)
  }

  /** The cursor while no button is down: a pointer over a gift or the star, a hand to drag elsewhere. */
  private idleCursor() {
    return this.hovered === -1 && !this.starHovered ? 'grab' : 'pointer'
  }

  /** The star's reach for the pointer, in device pixels: the star itself, and never less than 12 CSS pixels. */
  private starHitRadius(layout: TreeLayout) {
    return Math.max(layout.starRadius * this.scale, 12 * this.dpr)
  }

  /** Whether a point, in device pixels, is on the star. */
  private onStar(sx: number, sy: number) {
    const layout = this.layout
    if (!layout) return false
    const c = this.toScreen(0, 0)
    return Math.hypot(sx - c.x, sy - c.y) <= this.starHitRadius(layout)
  }

  /** Device pixels per art pixel at which every gift is drawn whole. */
  get readable() {
    return Math.max(1, Math.round(this.dpr))
  }

  /** CSS-pixel rectangle of the star relative to the canvas, or null before there is a tree. */
  starRect() {
    const layout = this.layout
    if (!layout) return null
    const r = this.starHitRadius(layout)
    const c = this.toScreen(0, 0)
    return { x: (c.x - r) / this.dpr, y: (c.y - r) / this.dpr, width: (2 * r) / this.dpr, height: (2 * r) / this.dpr }
  }

  /** CSS-pixel rectangle of a gift relative to the canvas. */
  rectOf(index: number) {
    const scene = this.scene!
    if (this.farLevel >= 0) {
      const k = this.drawn.index.lastIndexOf(index)
      if (k !== -1) {
        const d = this.drawn.scale
        return { x: this.drawn.x[k]! / this.dpr, y: this.drawn.y[k]! / this.dpr, width: (scene.width[index]! * d) / this.dpr, height: (scene.height[index]! * d) / this.dpr }
      }
    }
    const p = this.toScreen(scene.left[index]!, scene.top[index]!)
    const s = this.scale
    const w = Math.max(1, scene.width[index]! * s)
    const h = Math.max(1, scene.height[index]! * s)
    return { x: p.x / this.dpr, y: p.y / this.dpr, width: w / this.dpr, height: h / this.dpr }
  }

  isVisible(index: number) {
    const r = this.rectOf(index)
    const w = this.width / this.dpr
    const h = this.height / this.dpr
    return r.x + r.width > 0 && r.y + r.height > 0 && r.x < w && r.y < h
  }

  keydown(e: KeyboardEvent): boolean {
    this.flushDeferred()
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const dir = arrows[e.key]
    if (dir) {
      if (e.shiftKey || !this.scene || this.scene.size === 0) {
        this.panBy(dir[0] * this.width * 0.2, dir[1] * this.height * 0.2)
        return true
      }
      let next: number
      if (this.selected === -1) {
        next = this.scene.nearest(this.cx, this.cy)
      }
      else {
        next = this.scene.neighbour(this.selected, dir[0], dir[1])
      }
      if (next !== -1) {
        this.select(next, 'keyboard')
        this.ensureReadable(next)
      }
      return true
    }
    switch (e.key) {
      case '+':
      case '=':
        this.zoomBy(1)
        return true
      case '-':
      case '_':
        this.zoomBy(-1)
        return true
      case '0':
        this.fit()
        return true
      case 'Enter':
        if (this.selected !== -1) {
          this.callbacks.onActivate(this.selected)
          return true
        }
        return false
      case 'Escape':
        if (this.selected !== -1) {
          this.select(-1, 'keyboard')
          return true
        }
        return false
    }
    return false
  }

  private ensureReadable(index: number) {
    const wanted = READABLE_CSS_SCALE * this.dpr
    if (this.scale < wanted) {
      this.centreOn(index, READABLE_CSS_SCALE)
      return
    }
    const r = this.rectOf(index)
    const w = this.width / this.dpr
    const h = this.height / this.dpr
    if (r.x < w * 0.15 || r.y < h * 0.15 || r.x + r.width > w * 0.85 || r.y + r.height > h * 0.85) {
      const c = this.scene!.centreOf(index)
      this.cx = c.x
      this.cy = c.y
      this.changed()
    }
  }

  private devicePoint(e: MouseEvent) {
    const rect = this.canvas.getBoundingClientRect()
    return { x: (e.clientX - rect.left) * (this.width / rect.width), y: (e.clientY - rect.top) * (this.height / rect.height) }
  }

  private toScreen(wx: number, wy: number) {
    const s = this.scale
    const ox = Math.round(this.width / 2 - this.cx * s)
    const oy = Math.round(this.height / 2 - this.cy * s)
    return { x: ox + wx * s, y: oy + wy * s }
  }

  private toWorld(sx: number, sy: number) {
    const s = this.scale
    const ox = Math.round(this.width / 2 - this.cx * s)
    const oy = Math.round(this.height / 2 - this.cy * s)
    return { x: (sx - ox) / s, y: (sy - oy) / s }
  }

  private hitAt(sx: number, sy: number): number {
    if (!this.scene) return -1
    if (this.farLevel >= 0) return this.hitDrawn(sx, sy)
    const w = this.toWorld(sx, sy)
    const slop = Math.ceil((6 * this.dpr) / this.scale)
    const exact = this.scene.hitTest(Math.floor(w.x), Math.floor(w.y))
    return exact !== -1 ? exact : this.scene.hitTest(Math.floor(w.x), Math.floor(w.y), slop)
  }

  private pointerDown(e: PointerEvent) {
    this.flushDeferred()
    this.canvas.setPointerCapture(e.pointerId)
    const p = this.devicePoint(e)
    this.pointers.set(e.pointerId, p)
    if (this.pointers.size === 1) {
      this.dragStart = { x: p.x, y: p.y, t: performance.now(), moved: false }
      this.canvas.style.cursor = 'grabbing'
    }
    else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()]
      this.pinchDistance = Math.hypot(a!.x - b!.x, a!.y - b!.y)
      this.pinchScale = this.s
      this.lastTap = null
      if (this.dragStart) this.dragStart.moved = true
    }
  }

  private pointerMove(e: PointerEvent) {
    this.flushDeferred()
    const p = this.devicePoint(e)
    const previous = this.pointers.get(e.pointerId)
    if (!previous) {
      if (e.pointerType !== 'mouse') return
      const index = this.hitAt(p.x, p.y)
      this.setHover(index)
      this.setStarHover(index === -1 && this.onStar(p.x, p.y))
      return
    }
    if (this.pointers.size === 2) {
      const others = [...this.pointers.entries()].filter(([id]) => id !== e.pointerId)
      const other = others[0]![1]
      const before = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 }
      const after = { x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 }
      this.pointers.set(e.pointerId, p)
      this.panBy(before.x - after.x, before.y - after.y)
      const distance = Math.hypot(p.x - other.x, p.y - other.y)
      if (this.pinchDistance > 0) this.zoomAt(snapScale(this.pinchScale * distance / this.pinchDistance, this.pinchScale), after.x, after.y)
      return
    }
    this.pointers.set(e.pointerId, p)
    if (this.dragStart && !this.dragStart.moved && Math.hypot(p.x - this.dragStart.x, p.y - this.dragStart.y) > 6 * this.dpr) {
      this.dragStart.moved = true
    }
    if (this.dragStart?.moved) this.panBy(previous.x - p.x, previous.y - p.y)
  }

  private pointerUp(e: PointerEvent, cancelled = false) {
    const p = this.devicePoint(e)
    this.pointers.delete(e.pointerId)
    if (this.pointers.size === 0) {
      const start = this.dragStart
      this.dragStart = null
      this.canvas.style.cursor = this.idleCursor()
      if (!cancelled && start && !start.moved) this.tap(p, e)
    }
    if (this.pointers.size < 2) this.pinchDistance = 0
  }

  private lastTap: { t: number, x: number, y: number, type: string, selected: number } | null = null

  /**
   * Selects the gift under a click or tap. A second one soon after, close
   * by, zooms in a step towards it instead, or out with Shift, and puts the
   * selection back as it was before the first.
   */
  private tap(p: { x: number, y: number }, e: PointerEvent) {
    const now = performance.now()
    const last = this.lastTap
    if (last && last.type === e.pointerType && now - last.t <= DOUBLE_TAP_MS && Math.hypot(p.x - last.x, p.y - last.y) <= DOUBLE_TAP_PX * this.dpr) {
      this.lastTap = null
      if (this.selected !== last.selected) this.select(last.selected, 'revert')
      this.zoomAt(stepFrom(this.s, e.shiftKey ? -1 : 1), p.x, p.y)
      return
    }
    this.lastTap = { t: now, x: p.x, y: p.y, type: e.pointerType, selected: this.selected }
    const index = this.hitAt(p.x, p.y)
    this.select(index, 'pointer')
    if (index === -1 && this.onStar(p.x, p.y)) this.callbacks.onStarActivate?.()
  }

  private pinchScale = 1
  private smoothAt = 0
  private smoothLog = 0
  private gestureScale = 0

  /**
   * Zooms by `doublings` towards a point, as a trackpad scroll or pinch
   * does, at no more than `MAX_ZOOM_RATE`. The zoom drawn is the scale
   * nearest to where the gesture has got to.
   */
  private zoomSmoothly(doublings: number, x: number, y: number) {
    const now = performance.now()
    const since = now - this.smoothAt
    const from = isWholeScale(this.s) ? undefined : this.s
    if (since > 250 || snapScale(2 ** this.smoothLog, from) !== this.s) this.smoothLog = Math.log2(this.s)
    const most = Math.min(0.25, Math.max(0.02, (Math.min(since, 250) * MAX_ZOOM_RATE) / 1000))
    this.smoothAt = now
    this.smoothLog = Math.min(Math.log2(MAX_SCALE), Math.max(Math.log2(MIN_SCALE), this.smoothLog + Math.max(-most, Math.min(most, doublings))))
    this.zoomAt(snapScale(2 ** this.smoothLog, from), x, y, true)
  }

  /**
   * Scrolling zooms (one button step per wheel notch) and a sideways scroll
   * pans. While the page itself scrolls, only a pinch zooms the tree.
   */
  private wheel(e: WheelEvent) {
    if (this.gestureScale) {
      e.preventDefault()
      return
    }
    const p = this.devicePoint(e)
    const unit = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? this.height / this.dpr : 1
    const dx = e.deltaX * unit
    const dy = e.deltaY * unit
    if (e.ctrlKey) {
      e.preventDefault()
      this.zoomSmoothly(-dy * PINCH_ZOOM, p.x, p.y)
      return
    }
    const root = document.scrollingElement ?? document.documentElement
    if (root.scrollHeight > root.clientHeight) return
    e.preventDefault()
    if (Math.abs(dx) > Math.abs(dy)) {
      this.panBy(dx * this.dpr, 0)
      return
    }
    const notched = e.deltaMode !== 0 || (Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50 && e.deltaX === 0)
    if (!notched) {
      this.zoomSmoothly(-dy * SCROLL_ZOOM, p.x, p.y)
      return
    }
    this.wheelAccumulator += dy
    while (Math.abs(this.wheelAccumulator) >= 90) {
      const by = this.wheelAccumulator > 0 ? -1 : 1
      this.zoomAt(stepFrom(this.s, by), p.x, p.y)
      this.wheelAccumulator += by * 90
    }
  }

  /** Safari's trackpad pinch, which arrives as gesture events rather than as wheel events with Ctrl. */
  private gesture(e: PinchGesture, phase: 'start' | 'change' | 'end') {
    e.preventDefault()
    if (phase === 'end') {
      this.gestureScale = 0
      return
    }
    if (phase === 'start') this.gestureScale = this.s
    if (!this.gestureScale) return
    const p = this.devicePoint(e as unknown as MouseEvent)
    this.zoomAt(snapScale(this.gestureScale * e.scale, this.gestureScale), p.x, p.y)
  }

  /** Hit test against the gifts drawn in the far view, front-most first, then the nearest within a few pixels. */
  private hitDrawn(sx: number, sy: number): number {
    const scene = this.scene!
    const { index, x, y, scale: d } = this.drawn
    const slop = 6 * this.dpr
    let best = -1
    let bestDistance = Infinity
    for (let k = index.length - 1; k >= 0; k--) {
      const i = index[k]!
      const w = scene.width[i]! * d
      const h = scene.height[i]! * d
      const dx = sx < x[k]! ? x[k]! - sx : sx >= x[k]! + w ? sx - x[k]! - w : 0
      const dy = sy < y[k]! ? y[k]! - sy : sy >= y[k]! + h ? sy - y[k]! - h : 0
      if (dx === 0 && dy === 0 && scene.rasteriser.covers(i, Math.floor((sx - x[k]!) / d), Math.floor((sy - y[k]!) / d))) return i
      const distance = Math.hypot(dx, dy)
      if (distance <= slop && distance < bestDistance) {
        best = i
        bestDistance = distance
      }
    }
    return best
  }

  private changed() {
    this.clampCamera()
    this.updateLevel()
    this.scheduleThinned()
    this.callbacks.onCamera()
    this.request()
  }

  private updateLevel() {
    if (!this.scene || !this.far) return
    const next = farLevelFor(this.scale, this.readable)
    if (next === this.farLevel) return
    const previous = this.farLevel
    this.farLevel = next
    this.levelFade = previous === -2 || this.reducedMotion.matches ? null : { from: previous, to: next, start: performance.now() }
    const perf = window.__TREE_PERF__
    if (perf && this.levelFade) perf.fades = (perf.fades ?? 0) + 1
  }

  private thinned = false
  private thinnedTimer: ReturnType<typeof setTimeout> | undefined

  private scheduleThinned() {
    clearTimeout(this.thinnedTimer)
    this.thinnedTimer = setTimeout(() => this.updateThinned(), 120)
  }

  /** Checks whether any gift in view is left out at the current far level. */
  private updateThinned() {
    const scene = this.scene
    let thinned = false
    if (scene && this.far && this.farLevel >= 1) {
      const tl = this.toWorld(0, 0)
      const br = this.toWorld(this.width, this.height)
      const { left, top, width, height, kind } = scene
      const level = this.far.level
      for (let i = 0; i < scene.size && !thinned; i++) {
        if (level[i]! >= this.farLevel) continue
        const ornament = kind[i] === KIND_ORNAMENT
        const ax = ornament ? scene.ornamentX(i, this.enlarged) : left[i]! + width[i]! / 2
        const ay = ornament ? top[i]! + 1 : top[i]! + height[i]!
        thinned = ax >= tl.x && ax <= br.x && ay >= tl.y && ay <= br.y
      }
    }
    const perf = window.__TREE_PERF__
    if (perf && scene) perf.thinned = thinned
    if (thinned === this.thinned) return
    this.thinned = thinned
    this.callbacks.onThinned(thinned)
  }

  private clampCamera() {
    if (!this.scene) return
    const b = this.scene.layout.bounds
    this.cx = Math.min(b.maxX, Math.max(b.minX, this.cx))
    this.cy = Math.min(b.maxY, Math.max(b.minY, this.cy))
  }

  setMotion(on: boolean) {
    this.motion = on
    if (!on) clearTimeout(this.snowTimer)
    this.request()
  }

  /** Draws the scene and the snow again in the next frame. */
  request() {
    this.sceneDirty = true
    this.requestAmbient()
  }

  /** Draws the snow and the stars again in the next frame, leaving the scene as it is. */
  private requestAmbient() {
    if (this.raf || document.hidden) return
    this.raf = requestAnimationFrame(t => this.frame(t))
  }

  private seedSnow() {
    const cssArea = (this.width / this.dpr) * (this.height / this.dpr)
    const count = Math.min(420, Math.round(cssArea / 5000))
    this.flakes = Array.from({ length: count }, (_, i) => {
      const h = mix32(i + 1)
      return {
        x: (h % 10_000) / 10_000 * this.width,
        y: ((h >>> 12) % 10_000) / 10_000 * this.height,
        speed: 14 + ((h >>> 4) % 26),
        phase: (h % 628) / 100,
        size: (h & 3) === 0 ? 3 : 2,
        near: (h >>> 20) % 10 < 3,
      }
    })
    for (const flake of this.flakes) {
      if (flake.near) flake.speed *= 1.6
      else flake.size = Math.min(2, flake.size)
    }
  }

  private snowFrom: { x: number, y: number, scale: number } | null = null

  /** Whether world point (x, y) is behind the tree or its pile of presents, so a far flake there is hidden. */
  private behindTree(x: number, y: number): boolean {
    const layout = this.scene?.layout
    if (!layout) return false
    if (y >= 0 && y <= layout.branchHeight && Math.abs(x) <= branchHalfWidth(layout, y)) return true
    const r = layout.pileRadius
    const u = x / r
    return Math.abs(u) <= 1 && y <= layout.groundY + layout.pileDepth * Math.sqrt(1 - u * u) && y >= layout.groundY - layout.pileHeight * (1 - u * u) - 24
  }

  /**
   * A cached tile, or undefined. Missing tiles are queued for the worker, or
   * drawn here when there is no worker and `allowRender` is set.
   */
  private tile(step: number, tx: number, ty: number, now: number, allowRender: boolean, gifts = true): Tile | undefined {
    const key = tileKey(step, tx, ty, gifts)
    const tile = this.tiles.get(key)
    if (tile) {
      tile.used = now
      return tile
    }
    if (this.worker) {
      this.wanted.push({ key, step, tx, ty, gifts })
      return undefined
    }
    if (!allowRender || !this.scene) return undefined
    const world = TILE * step
    this.scene.rasterise(this.buffer, tx * world, ty * world, TILE, step, gifts)
    const canvas = document.createElement('canvas')
    canvas.width = TILE
    canvas.height = TILE
    canvas.getContext('2d')!.putImageData(this.image, 0, 0)
    return this.store(key, canvas)
  }

  private store(key: string, image: HTMLCanvasElement | ImageBitmap): Tile {
    const now = performance.now()
    const tile = { image, used: now, arrived: this.opening === -1 && now - this.resizedAt > RESIZE_STILL_MS ? now : -Infinity }
    this.tiles.set(key, tile)
    if (this.tiles.size > MAX_TILES) {
      let oldest: string | undefined
      let oldestUsed = Infinity
      for (const [k, t] of this.tiles) {
        if (t.used < oldestUsed) {
          oldest = k
          oldestUsed = t.used
        }
      }
      if (oldest) {
        const evicted = this.tiles.get(oldest)!
        if ('close' in evicted.image) evicted.image.close()
        this.tiles.delete(oldest)
      }
    }
    return tile
  }

  private sendWanted() {
    if (!this.worker || !this.workerReady) return
    this.wanted.sort((a, b) => Number(a.gifts) - Number(b.gifts))
    const keys = this.wanted.map(t => t.key).join(',')
    if (keys === this.lastWanted) return
    this.lastWanted = keys
    this.worker.postMessage({ type: 'want', generation: this.generation, tiles: this.wanted })
  }

  private frame(time: number) {
    this.raf = 0
    const changed = this.sceneDirty
    const tick = Math.floor(time / TWINKLE_MS)
    const twinkled = this.motion && tick !== this.twinkleTick && this.scale >= 0.5
    if (this.motion) this.twinkleTick = tick
    if (this.motion && !changed && !twinkled && !this.stars.length && time - this.lastFrame < SNOW_FRAME_MS - 4) {
      this.scheduleSnow()
      return
    }
    const start = performance.now()
    const dt = this.lastFrame ? Math.min(100, time - this.lastFrame) : 16
    this.lastFrame = time
    const drawScene = changed || twinkled || this.sceneStale
    const direct = changed || (drawScene && (!this.motion || time - this.sceneChangedAt < SCENE_STILL_MS))
    if (changed) this.sceneChangedAt = time
    this.sceneDirty = false
    let complete = true
    if (direct) {
      this.ctx = this.screen
      complete = this.drawScene(time, start)
      this.sceneStale = true
    }
    else if (drawScene) {
      this.ctx = this.sceneContext
      complete = this.drawScene(time, start)
      this.sceneStale = false
      this.screen.drawImage(this.sceneCanvas, 0, 0)
    }
    else if (this.shownFlakes) {
      for (const [x, y, size] of this.shownFlakes) this.screen.drawImage(this.sceneCanvas, x, y, size, size, x, y, size, size)
    }
    else {
      this.screen.drawImage(this.sceneCanvas, 0, 0)
    }
    this.shownFlakes = this.stars.length || direct ? null : []
    this.drawStars(performance.now())
    this.drawSnow(dt)

    const end = performance.now()
    const perf = window.__TREE_PERF__
    if (perf) perf.frames.push(end - start)
    if (drawScene && complete && this.staleTiles) {
      for (const tile of this.staleTiles.values()) {
        if ('close' in tile.image) tile.image.close()
      }
      this.staleTiles = null
    }
    if (drawScene && this.scene && complete && !this.readyReported) {
      this.readyReported = true
      treeMark('frame')
      const info = { buildMs: this.buildMs, firstFrameMs: end - this.dataAt }
      if (perf) perf.ready = info
      this.opening = -1
      this.callbacks.onReady(info)
      this.requestBackdrop(true)
    }
    if ((!complete && !this.worker) || this.flashUntil > end) this.request()
    if (this.motion) this.scheduleSnow()
  }

  /** Asks for the next frame of falling snow, at most `SNOW_FRAME_MS` after the last frame drawn. */
  private scheduleSnow() {
    if (this.raf) return
    clearTimeout(this.snowTimer)
    this.snowTimer = setTimeout(() => this.requestAmbient(), Math.max(0, this.lastFrame + SNOW_FRAME_MS - SNOW_FRAME_LEAD_MS - performance.now()))
  }

  /** Draws the scene under the snow and the stars. Returns whether every part of the view is drawn. */
  private drawScene(time: number, start: number): boolean {
    const ctx = this.ctx
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = THEME.background
    ctx.fillRect(0, 0, this.width, this.height)

    let complete = true
    if (this.scene) {
      const s = this.scale
      const step = stepOf(s)
      const tileScreen = s >= 1 ? TILE * s : TILE
      const ox = Math.round(this.width / 2 - this.cx * s)
      const oy = Math.round(this.height / 2 - this.cy * s)
      const tx0 = Math.floor(-ox / tileScreen)
      const ty0 = Math.floor(-oy / tileScreen)
      const tx1 = Math.floor((this.width - ox) / tileScreen)
      const ty1 = Math.floor((this.height - oy) / tileScreen)
      const now = performance.now()
      const order: [number, number][] = []
      for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) order.push([tx, ty])
      }
      const mx = (tx0 + tx1) / 2
      const my = (ty0 + ty1) / 2
      order.sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my))
      const firstFrame = !this.readyReported
      this.wanted = []
      const shown = this.drawBackdrop(ox, oy, s) ? 1 : 0
      const perfViews = window.__TREE_PERF__
      if (perfViews && shown && (perfViews.views ??= []).length < 50) {
        const r = this.selected === -1 ? null : this.rectOf(this.selected)
        perfViews.views.push({ scale: s / this.dpr, selected: this.selected, x: r ? r.x + r.width / 2 : 0, y: r ? r.y + r.height / 2 : 0, origin: { x: ox / this.dpr, y: oy / this.dpr } })
      }
      const dissolve = !this.reducedMotion.matches
      const layer = (gifts: boolean, alpha: number, request: boolean) => {
        let done = true
        ctx.globalAlpha = alpha * shown
        for (const [tx, ty] of order) {
          const dx = ox + tx * tileScreen
          const dy = oy + ty * tileScreen
          const tile = request
            ? this.tile(step, tx, ty, now, firstFrame || performance.now() - start < FRAME_BUDGET_MS, gifts)
            : this.tiles.get(tileKey(step, tx, ty, gifts))
          const settling = tile && gifts && dissolve && now - tile.arrived < DISSOLVE_MS
          const behind = this.backdropShows(step, dx, dy, tileScreen)
          if (gifts && settling) {
            const under = this.staleTiles?.get(tileKey(step, tx, ty, true)) ?? (behind ? undefined : this.tile(step, tx, ty, now, false, false))
            if (!this.drawFallback(step, tx, ty, dx, dy, tileScreen, now, true) && under) ctx.drawImage(under.image, dx, dy, tileScreen, tileScreen)
          }
          else if (gifts && !tile && !behind && !this.staleTiles?.has(tileKey(step, tx, ty, true))) {
            const bare = this.tile(step, tx, ty, now, false, false)
            if (bare) ctx.drawImage(bare.image, dx, dy, tileScreen, tileScreen)
          }
          if (tile && settling) {
            tile.used = now
            this.drawSettling(tile, dx, dy, tileScreen, now)
            continue
          }
          if (tile) {
            tile.used = now
            ctx.drawImage(tile.image, dx, dy, tileScreen, tileScreen)
            continue
          }
          if (!gifts && behind) continue
          done = false
          const stale = this.staleTiles?.get(tileKey(step, tx, ty, gifts))
          if (stale) ctx.drawImage(stale.image, dx, dy, tileScreen, tileScreen)
          else if (request) this.drawFallback(step, tx, ty, dx, dy, tileScreen, now, gifts)
        }
        ctx.globalAlpha = 1
        return done
      }
      const fade = this.fadeProgress(now)
      let giftsReady = true
      if (this.farLevel >= 0) {
        complete = layer(false, 1, true)
        if (fade && fade.from === -1) layer(true, 1 - fade.t, false)
        this.drawTwinkles()
        giftsReady = shown ? this.drawGifts(fade, ox, oy, s) : false
      }
      else if (fade && fade.from >= 0) {
        const bare = layer(false, 1, true)
        complete = layer(true, bare ? fade.t : 1, true)
        if (bare && shown) this.drawGifts(fade, ox, oy, s)
      }
      else {
        complete = layer(true, 1, true)
        this.drawn = { index: [], x: [], y: [], scale: s }
      }
      complete &&= giftsReady && shown === 1
      if (this.settlingUntil > now) this.request()
      if (this.worker) {
        this.prefetch(step, tx0 - 1, ty0 - 1, tx1 + 1, ty1 + 1, start, now)
        this.sendWanted()
      }
      else if (complete && performance.now() - start < FRAME_BUDGET_MS / 2) {
        this.prefetch(step, tx0 - 1, ty0 - 1, tx1 + 1, ty1 + 1, start, now)
      }
      if (fade || !giftsReady) this.request()
      if (this.farLevel < 0) this.drawTwinkles()
      this.drawStarGlow()
      this.drawMarkers(time)
    }
    return complete
  }

  /** Draws the backdrop under everything, scaled by whole pixels. False until it exists. */
  private drawBackdrop(ox: number, oy: number, s: number): boolean {
    const b = this.backdrop
    this.backdropRect = null
    if (!b) return false
    const exact = b.step * s
    const scale = Math.abs(exact - Math.round(exact)) < 1e-6 ? Math.round(exact) : exact
    const x = Math.round(ox + b.x * s)
    const y = Math.round(oy + b.y * s)
    const width = b.image.width * scale
    const height = b.image.height * scale
    this.ctx.drawImage(b.image, x, y, width, height)
    if (b.generation === this.generation) this.backdropRect = { x0: x, y0: y, x1: x + width, y1: y + height, step: b.step }
    const perf = window.__TREE_PERF__
    if (perf) perf.backdropFor ??= b.sizedFor
    if (perf && perf.backdropCovered === undefined) perf.backdropCovered = x <= 0 && y <= 0 && x + width >= this.width && y + height >= this.height
    return true
  }

  private backdropRect: BackdropRect | null = null

  /** Whether this frame's backdrop already shows a bare tile drawn at `step` at screen position (dx, dy), as far as it is on screen. */
  private backdropShows(step: number, dx: number, dy: number, size: number): boolean {
    const r = this.backdropRect
    if (!r || r.step !== step) return false
    return Math.max(0, dx) >= r.x0 && Math.max(0, dy) >= r.y0 && Math.min(this.width, dx + size) <= r.x1 && Math.min(this.height, dy + size) <= r.y1
  }

  private settlingUntil = 0
  private settleMasks: HTMLCanvasElement[] = []
  private settleScratch: HTMLCanvasElement | null = null

  /**
   * Draws a tile part of the way through a dithered dissolve that fills in
   * from the top, like settling snow, one tile pixel at a time.
   */
  private drawSettling(tile: Tile, dx: number, dy: number, size: number, now: number) {
    const progress = (now - tile.arrived) / DISSOLVE_MS
    const stepIndex = Math.min(DISSOLVE_STEPS - 1, Math.floor(progress * DISSOLVE_STEPS))
    if (!this.settleMasks.length) this.settleMasks = settleMasks()
    this.settleScratch ??= Object.assign(document.createElement('canvas'), { width: TILE, height: TILE })
    const scratch = this.settleScratch.getContext('2d')!
    scratch.globalCompositeOperation = 'copy'
    scratch.drawImage(tile.image, 0, 0)
    scratch.globalCompositeOperation = 'destination-in'
    scratch.drawImage(this.settleMasks[stepIndex]!, 0, 0)
    this.ctx.drawImage(this.settleScratch, dx, dy, size, size)
    this.settlingUntil = Math.max(this.settlingUntil, tile.arrived + DISSOLVE_MS)
    const perf = window.__TREE_PERF__
    if (perf) perf.settling = (perf.settling ?? 0) + 1
  }

  /** Stands in for a missing tile with a coarser cached one, scaled up by whole pixels. */
  private drawFallback(step: number, tx: number, ty: number, dx: number, dy: number, tileScreen: number, now: number, gifts: boolean): boolean {
    for (let factor = 2; factor <= 8; factor *= 2) {
      const parent = this.tiles.get(tileKey(step * factor, Math.floor(tx / factor), Math.floor(ty / factor), gifts))
      if (!parent) continue
      parent.used = now
      const part = TILE / factor
      const sx = (((tx % factor) + factor) % factor) * part
      const sy = (((ty % factor) + factor) % factor) * part
      this.ctx.drawImage(parent.image, sx, sy, part, part, dx, dy, tileScreen, tileScreen)
      return true
    }
    return false
  }

  private prefetch(step: number, x0: number, y0: number, x1: number, y1: number, start: number, now: number) {
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (ty !== y0 && ty !== y1 && tx !== x0 && tx !== x1) continue
        const gifts = this.farLevel < 0
        if (this.tiles.has(tileKey(step, tx, ty, gifts))) continue
        if (!this.worker && performance.now() - start > FRAME_BUDGET_MS / 2) {
          this.request()
          return
        }
        this.tile(step, tx, ty, now, true, gifts)
      }
    }
  }

  private fadeProgress(now: number): { from: number, to: number, t: number } | null {
    if (!this.levelFade) return null
    const t = (now - this.levelFade.start) / LEVEL_FADE_MS
    if (t >= 1) {
      this.levelFade = null
      return null
    }
    return { from: this.levelFade.from, to: this.levelFade.to, t: 1 - (1 - t) ** 3 }
  }

  /** Which gifts' images the renderer has made. */
  private spriteMade = new Uint8Array(0)

  /** Makes far-view images in idle time, farthest level first, so zooming rarely waits for them. */
  private warmSprites(generation: number) {
    const far = this.far
    if (!far || typeof requestIdleCallback === 'undefined') return
    let level = far.shown.length - 1
    let k = 0
    const work = (deadline: IdleDeadline) => {
      const scene = this.scene
      if (generation !== this.generation || !scene) return
      while (level >= 1 && deadline.timeRemaining() > 2) {
        const list = far.shown[level]!
        for (const end = Math.min(list.length, k + 64); k < end; k++) {
          const i = list[k]!
          if (this.spriteMade[i]) continue
          scene.rasteriser.giftPixels(i)
          this.spriteMade[i] = 1
        }
        if (k >= list.length) {
          level--
          k = 0
        }
      }
      if (level >= 1) requestIdleCallback(work)
    }
    requestIdleCallback(work)
  }

  /**
   * Draws the gifts that represent the others in the far view, at a readable
   * size and where they really are, fading the ones a level change reveals
   * or hides. Returns false while some images are still being made.
   */
  private drawGifts(fade: { from: number, to: number, t: number } | null, ox: number, oy: number, s: number): boolean {
    const far = this.far!
    let level = this.farLevel
    let changing: (i: number) => boolean = () => false
    let changingAlpha = 1
    if (fade && fade.from >= 1 && fade.to >= 1) {
      if (fade.to < fade.from) {
        level = fade.to
        changing = i => far.level[i]! < fade.from
        changingAlpha = fade.t
      }
      else {
        level = fade.from
        changing = i => far.level[i]! < fade.to
        changingAlpha = 1 - fade.t
      }
    }
    else if (fade && fade.to === -1) {
      level = fade.from
    }
    const d = this.farLevel >= 0 ? this.readable : s
    const enlarged = d / s
    const key = `${ox},${oy},${s},${d},${level},${this.width}x${this.height},${fade ? `${fade.from}>${fade.to}` : ''}`
    let layers = this.giftLayers
    if (!layers || layers.key !== key || !layers.ready) {
      layers = this.composeGifts(key, level, changing, ox, oy, s, d, enlarged, layers)
      this.giftLayers = layers
    }
    this.drawn = layers.drawn
    if (layers.common.box) this.ctx.drawImage(layers.common.canvas, 0, 0)
    if (layers.changing.box && changingAlpha > 0) {
      this.ctx.globalAlpha = changingAlpha
      this.ctx.drawImage(layers.changing.canvas, 0, 0)
      this.ctx.globalAlpha = 1
    }
    if (changingAlpha < 0.5) this.drawn = layers.drawnCommon
    return layers.ready
  }

  private giftLayers: GiftLayers | null = null

  /** How many times its own size each far-view image is drawn. */
  private get enlarged(): number {
    return this.farLevel >= 0 ? this.readable / this.scale : 1
  }

  /**
   * Draws the far view's gifts for one camera into two screen-sized layers:
   * the ones shown at both levels of a fade, and the ones it reveals or hides.
   */
  private composeGifts(key: string, level: number, changing: (i: number) => boolean, ox: number, oy: number, s: number, d: number, enlarged: number, previous: GiftLayers | null): GiftLayers {
    const scene = this.scene!
    const common = this.clearLayer(previous?.common)
    const moving = this.clearLayer(previous?.changing)
    const drawn: DrawnGifts = { index: [], x: [], y: [], scale: d }
    const drawnCommon: DrawnGifts = { index: [], x: [], y: [], scale: d }
    const list = this.far!.shown[level] ?? new Int32Array(0)
    const margin = (48 * d) / s
    const tl = this.toWorld(0, 0)
    const br = this.toWorld(this.width, this.height)
    const { left, top, width, height, kind } = scene
    const made = this.spriteMade
    let budget = this.readyReported ? SPRITE_BUDGET : Infinity
    let ready = true
    const x0 = tl.x - margin
    const x1 = br.x + margin
    const y0 = tl.y - margin
    const y1 = br.y + margin
    for (let n = 0; n < list.length; n++) {
      const i = list[n]!
      const ornament = kind[i] === KIND_ORNAMENT
      const ax = ornament ? scene.ornamentX(i, enlarged) : left[i]! + width[i]! / 2
      const ay = ornament ? top[i]! + 1 : top[i]! + height[i]!
      if (ax < x0 || ax > x1 || ay < y0 || ay > y1) continue
      if (!made[i]) {
        if (budget-- <= 0) {
          ready = false
          continue
        }
        made[i] = 1
      }
      const w = width[i]! * d
      const h = height[i]! * d
      const x = Math.round(ox + ax * s - w / 2)
      const y = ornament ? Math.round(oy + ay * s - d) : Math.round(oy + ay * s - h)
      const isChanging = changing(i)
      blitScaled(isChanging ? moving : common, scene.rasteriser.giftPixels(i), x, y, d)
      drawn.index.push(i)
      drawn.x.push(x)
      drawn.y.push(y)
      if (!isChanging) {
        drawnCommon.index.push(i)
        drawnCommon.x.push(x)
        drawnCommon.y.push(y)
      }
    }
    this.showLayer(common)
    this.showLayer(moving)
    return { key, common, changing: moving, drawn, drawnCommon, ready }
  }

  private clearLayer(old: PixelLayer | undefined): PixelLayer {
    if (!old || old.canvas.width !== this.width || old.canvas.height !== this.height) {
      const canvas = Object.assign(document.createElement('canvas'), { width: this.width, height: this.height })
      const pixels = new Uint32Array(this.width * this.height)
      return { canvas, ctx: canvas.getContext('2d')!, pixels, image: new ImageData(new Uint8ClampedArray(pixels.buffer), this.width, this.height), box: null, shown: null }
    }
    const box = old.box
    if (box) {
      for (let y = box.y0; y < box.y1; y++) old.pixels.fill(0, y * this.width + box.x0, y * this.width + box.x1)
    }
    old.box = null
    return old
  }

  private showLayer(layer: PixelLayer) {
    const was = layer.shown
    if (was) layer.ctx.clearRect(was.x0, was.y0, was.x1 - was.x0, was.y1 - was.y0)
    const box = layer.box
    if (box) layer.ctx.putImageData(layer.image, 0, 0, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0)
    layer.shown = box ? { ...box } : null
  }

  private drawTwinkles() {
    const scene = this.scene!
    const s = this.scale
    if (s < 0.5) return
    const tl = this.toWorld(0, 0)
    const br = this.toWorld(this.width, this.height)
    const tick = this.motion ? this.twinkleTick : 0
    const ctx = this.ctx
    const px = Math.max(1, Math.round(s))
    const lights = scene.rasteriser.lightsIn(tl.x, tl.y, br.x, br.y)
    ctx.fillStyle = THEME.sparkle
    for (let i = 0; i < lights.length && i < 600; i++) {
      if ((mix32(Math.imul(lights[i]!.x, 7919) ^ lights[i]!.y ^ tick) & 7) !== 0) continue
      const p = this.toScreen(lights[i]!.x, lights[i]!.y)
      ctx.fillRect(Math.round(p.x) - px, Math.round(p.y), px * 3, px)
      ctx.fillRect(Math.round(p.x), Math.round(p.y) - px, px, px * 3)
    }
    if (s < 1 || this.farLevel >= 0) return
    const items = scene.itemsIn(tl.x, tl.y, br.x, br.y)
    ctx.fillStyle = THEME.snow
    let drawn = 0
    for (let k = 0; k < items.length && drawn < 80; k++) {
      const i = items[k]!
      if (scene.kind[i] !== KIND_ORNAMENT) continue
      if ((mix32(scene.seed[i]! + tick) % 23) !== 0) continue
      drawn++
      const p = this.toScreen(scene.left[i]! + 2, scene.top[i]! + 4)
      ctx.fillRect(Math.round(p.x) - px, Math.round(p.y), px * 3, px)
      ctx.fillRect(Math.round(p.x), Math.round(p.y) - px, px, px * 3)
    }
  }

  private drawMarkers(time: number) {
    const marks: [number, string, number][] = []
    if (this.hovered !== -1 && this.hovered !== this.selected) marks.push([this.hovered, THEME.hover, 1])
    if (this.selected !== -1) marks.push([this.selected, THEME.selection, 2])
    const ctx = this.ctx
    for (const [index, colour, weight] of marks) {
      const r = this.rectOf(index)
      const flashing = index === this.selected && this.flashUntil > time && this.motion && !this.reducedMotion.matches && Math.floor(time / 300) % 2 === 1
      const t = Math.max(2, Math.round(weight * this.dpr * 1.5))
      const pad = Math.round(3 * this.dpr)
      const x = Math.round(r.x * this.dpr) - pad - t
      const y = Math.round(r.y * this.dpr) - pad - t
      const w = Math.round(r.width * this.dpr) + (pad + t) * 2
      const h = Math.round(r.height * this.dpr) + (pad + t) * 2
      const arm = Math.max(t * 3, Math.round(Math.min(w, h) / 3))
      ctx.fillStyle = flashing ? THEME.flash : THEME.outline
      this.brackets(x - 1, y - 1, w + 2, h + 2, arm + 1, t + 2)
      ctx.fillStyle = colour
      this.brackets(x, y, w, h, arm, t)
      if (index === this.selected && r.width * this.dpr < 6) {
        const size = Math.round(6 * this.dpr)
        const cx = x + Math.round(w / 2)
        for (let row = 0; row < size; row++) {
          ctx.fillRect(cx - (size - row), y - size * 2 + row, (size - row) * 2, 1)
        }
      }
    }
  }

  private brackets(x: number, y: number, w: number, h: number, arm: number, t: number) {
    const ctx = this.ctx
    ctx.fillRect(x, y, arm, t)
    ctx.fillRect(x, y, t, arm)
    ctx.fillRect(x + w - arm, y, arm, t)
    ctx.fillRect(x + w - t, y, t, arm)
    ctx.fillRect(x, y + h - t, arm, t)
    ctx.fillRect(x, y + h - arm, t, arm)
    ctx.fillRect(x + w - arm, y + h - t, arm, t)
    ctx.fillRect(x + w - t, y + h - arm, t, arm)
  }

  /** How brightly the star glows, from `getStarGlow`. */
  private glow = 0

  /**
   * Short pixel rays around the star that shine brighter as gifts are added.
   * They stay the same length, so the star never looks bigger. None points
   * down, where it would cross the tree. At full glow a spark sometimes sits
   * at the end of one ray.
   */
  private drawStarGlow() {
    const layout = this.layout
    if (!layout || this.glow === 0) return
    const ctx = this.ctx
    const s = this.scale
    const unit = Math.max(Math.round(this.dpr), Math.round(s))
    const centre = this.toScreen(0, 0)
    const cx = Math.round(centre.x)
    const cy = Math.round(centre.y)
    const inner = Math.max(unit * 2, Math.round(layout.starRadius * s)) + unit
    const length = Math.min(STAR_RAY_MAX_UNITS, Math.max(2, Math.round((layout.starRadius * s * 0.3) / unit)))
    const strength = 0.15 + (0.65 * this.glow) / STAR_GLOW_MAX
    const rays: [number, number, number][] = [[1, 0, length], [-1, 0, length], [0, -1, length]]
    if (this.glow >= 3) rays.push([1, 1, length >> 1], [-1, 1, length >> 1], [1, -1, length >> 1], [-1, -1, length >> 1])
    ctx.fillStyle = THEME.sparkle
    for (const [dx, dy, steps] of rays) {
      const start = dx && dy ? Math.round(inner * 0.7) : inner
      for (let j = 0; j < steps; j++) {
        ctx.globalAlpha = strength * (1 - j / steps)
        ctx.fillRect(cx + dx * (start + j * unit) - unit / 2, cy + dy * (start + j * unit) - unit / 2, unit, unit)
      }
    }
    ctx.globalAlpha = 1
    const tick = this.twinkleTick
    if (this.glow < STAR_GLOW_MAX || !this.motion || this.reducedMotion.matches || tick % 3 !== 0) return
    const [dx, dy, steps] = rays[(tick / 3) % rays.length]!
    const reach = inner + (steps - 1) * unit
    ctx.fillStyle = THEME.snow
    ctx.fillRect(cx + dx * reach - unit / 2, cy + dy * reach - unit / 2, unit, unit)
  }

  private stars: { start: number, x0: number, y0: number, x1: number, y1: number }[] = []

  /**
   * Sends one shooting star per new gift across the sky, at most a few per
   * call, ending at the gift when it is on screen. Ambient motion: nothing is
   * sent while motion is paused or reduced. Returns how many were sent.
   */
  launchStars(ids: string[]): number {
    if (!this.motion || this.reducedMotion.matches || !this.scene) return 0
    const now = performance.now()
    const sent = ids.slice(0, MAX_STARS_PER_CHECK)
    sent.forEach((id, k) => {
      const index = this.scene!.indexOf(id)
      const h = mix32(hashSeed(id))
      let x1 = (0.2 + ((h & 0xFFFF) / 0xFFFF) * 0.6) * this.width
      let y1 = (0.25 + (((h >>> 16) & 0xFF) / 0xFF) * 0.3) * this.height
      if (index !== -1 && this.isVisible(index)) {
        const r = this.rectOf(index)
        x1 = (r.x + r.width / 2) * this.dpr
        y1 = (r.y + r.height / 2) * this.dpr
      }
      const fromLeft = x1 > this.width / 2
      const x0 = fromLeft ? x1 - this.width * 0.45 : x1 + this.width * 0.45
      this.stars.push({ start: now + k * 700, x0, y0: -20 * this.dpr, x1, y1 })
    })
    const perf = window.__TREE_PERF__
    if (perf) perf.stars = (perf.stars ?? 0) + sent.length
    this.requestAmbient()
    return sent.length
  }

  private drawStars(now: number) {
    if (!this.motion) this.stars = []
    if (!this.stars.length) return
    const ctx = this.screen
    const unit = Math.max(3, Math.round(3 * this.dpr))
    this.stars = this.stars.filter(star => now - star.start < STAR_MS)
    for (const star of this.stars) {
      const t = (now - star.start) / STAR_MS
      if (t < 0) continue
      const eased = 1 - (1 - t) ** 2
      const distance = Math.max(1, Math.hypot(star.x1 - star.x0, star.y1 - star.y0))
      const segments = Math.round((240 * this.dpr) / unit)
      const fade = t > 0.8 ? (1 - t) / 0.2 : 1
      for (let j = 0; j < segments; j++) {
        const tj = eased - (j * unit) / distance
        if (tj < 0) break
        const x = Math.round((star.x0 + (star.x1 - star.x0) * tj) / unit) * unit
        const y = Math.round((star.y0 + (star.y1 - star.y0) * tj) / unit) * unit
        ctx.globalAlpha = (1 - j / segments) * fade
        ctx.fillStyle = j < 3 ? THEME.snow : THEME.sparkle
        const size = j === 0 ? unit * 2 : unit
        ctx.fillRect(x - (size - unit) / 2, y - (size - unit) / 2, size, size)
      }
    }
    ctx.globalAlpha = 1
    this.requestAmbient()
  }

  /**
   * Two layers of snow. Far flakes sit behind the tree and move a little with
   * a pan; near flakes move more, grow with the zoom in whole pixels and thin
   * out as they grow. Paused snow holds still.
   */
  private drawSnow(dt: number) {
    const ctx = this.screen
    const unit = Math.max(1, Math.round(this.dpr))
    const s = this.scale
    const ox = this.width / 2 - this.cx * s
    const oy = this.height / 2 - this.cy * s
    const from = this.snowFrom
    const pan = from && from.scale === s ? { x: ox - from.x, y: oy - from.y } : { x: 0, y: 0 }
    this.snowFrom = { x: ox, y: oy, scale: s }
    const grow = Math.min(NEAR_FLAKE_MAX, Math.max(1, Math.round(Math.sqrt(s / this.fitScale))))
    const pad = 4 * this.dpr
    const clear = this.scene
      ? [this.hovered, this.selected].filter(i => i !== -1).map((i) => {
          const r = this.rectOf(i)
          return { x0: r.x * this.dpr - pad, y0: r.y * this.dpr - pad, x1: (r.x + r.width) * this.dpr + pad, y1: (r.y + r.height) * this.dpr + pad }
        })
      : []
    const drawn: [number, number, number][] = []
    ctx.fillStyle = THEME.snow
    for (let i = 0; i < this.flakes.length; i++) {
      const flake = this.flakes[i]!
      if (this.motion) {
        const depth = flake.near ? SNOW_PARALLAX.near : SNOW_PARALLAX.far
        flake.x = (((flake.x + pan.x * depth) % this.width) + this.width) % this.width
        flake.y += pan.y * depth + (flake.speed * this.dpr * dt) / 1000
        flake.phase += dt / 1400
        if (flake.y > this.height) {
          flake.y -= this.height + flake.size * unit
          flake.x = Math.random() * this.width
        }
        else if (flake.y < -flake.size * unit * NEAR_FLAKE_MAX) flake.y += this.height
      }
      if (flake.near && i % (grow * grow) !== 0) continue
      const size = flake.size * unit * (flake.near ? grow : 1)
      const x = Math.round((flake.x + Math.sin(flake.phase) * 10 * this.dpr) / size) * size
      const y = Math.round(flake.y / size) * size
      if (!flake.near && this.behindTree((x - ox) / s, (y - oy) / s)) continue
      if (clear.some(r => x + size > r.x0 && x < r.x1 && y + size > r.y0 && y < r.y1)) continue
      ctx.globalAlpha = flake.near ? 0.9 : 0.6
      ctx.fillRect(x, y, size, size)
      this.shownFlakes?.push([x, y, size])
      if (flake.near) drawn.push([x, y, size])
    }
    ctx.globalAlpha = 1
    const perf = window.__TREE_PERF__
    if (perf?.snow) {
      const near = this.flakes.filter((f, i) => f.near && i % (grow * grow) === 0)
      perf.snow = { grow, near: near.length, farX: this.flakes.filter(f => !f.near).map(f => f.x), nearX: this.flakes.filter(f => f.near).map(f => f.x), drawn: drawn.map(([x, y, size]) => [x / this.dpr, y / this.dpr, size / this.dpr]), gifts: [this.hovered, this.selected].filter(i => i !== -1).map(i => this.rectOf(i)) }
    }
  }
}

/** Drives the tree canvas: rendering, zoom, pan, selection and ambient motion. */
export function useTreeView(canvas: Readonly<Ref<HTMLCanvasElement | null>>, callbacks: TreeViewCallbacks) {
  let engine: TreeEngine | null = null
  const ready = shallowRef(false)
  let worker = import.meta.client ? createTileWorker() : null
  /** Whether motion plays, held outside the engine so a choice made before it exists still applies. */
  let motion = false

  onMounted(() => {
    if (!canvas.value) return
    engine = new TreeEngine(canvas.value, callbacks, worker)
    engine.setMotion(motion)
    worker = null
    ready.value = true
  })
  onBeforeUnmount(() => {
    worker?.terminate()
    engine?.destroy()
    engine = null
  })

  return {
    ready,
    engine: () => engine,
    prepare: (stats: TreeStats) => engine?.prepare(stats),
    setData: (snapshot: TreeSnapshot, focus?: string) => engine?.setData(snapshot, focus),
    updateData: (snapshot: TreeSnapshot) => engine?.updateData(snapshot),
    launchStars: (ids: string[]) => engine?.launchStars(ids) ?? 0,
    parseSnapshot: (text: string) => engine?.parseSnapshot(text) ?? Promise.resolve(null),
    focusGift: (id: string) => engine?.focusGift(id) ?? false,
    zoomBy: (steps: number) => engine?.zoomBy(steps),
    fit: () => engine?.fit(),
    setMotion: (on: boolean) => {
      motion = on
      engine?.setMotion(on)
    },
    select: (index: number) => engine?.select(index, 'keyboard'),
    keydown: (e: KeyboardEvent) => engine?.keydown(e) ?? false,
  }
}
