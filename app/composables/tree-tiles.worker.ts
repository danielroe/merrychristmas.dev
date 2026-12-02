import type { TreeSnapshot } from '#shared/types/gift'
import { TreeScene } from '#shared/utils/art/scene'
import { snapshotChanges } from '#shared/utils/art/snapshot'
import { artRenderer } from '#shared/utils/art/style'

interface TileRequest {
  key: string
  step: number
  tx: number
  ty: number
  gifts: boolean
}

type Message
  = | { type: 'layout', generation: number, presents: number, ornaments: number, newThisChristmas: number }
    | { type: 'scene', generation: number, presents: string[], ornaments: string[], newThisChristmas: number, tile: number }
    | { type: 'want', generation: number, tiles: TileRequest[] }
    | { type: 'backdrop', generation: number, x: number, y: number, width: number, height: number, step: number }
    | { type: 'parse', request: number, text: string }

const scope = globalThis as unknown as {
  postMessage: (message: unknown, transfer: Transferable[]) => void
  addEventListener: (type: 'message', listener: (event: MessageEvent<Message>) => void) => void
}

let scene: TreeScene | null = null
/** A scene with no gifts, sized for the counts the page expects, that draws backdrops until the gifts arrive. */
let bare: TreeScene | null = null
let generation = -1
let size = 256
let queue: TileRequest[] = []
let scheduled = false
let buffer = new Uint32Array(size * size)
/** The gifts last drawn or parsed, which a refreshed tree is compared with. */
let known: Pick<TreeSnapshot, 'presents' | 'ornaments'> = { presents: [], ornaments: [] }

function work() {
  scheduled = false
  const next = queue.shift()
  if (!next || !scene) return
  const world = size * next.step
  scene.rasterise(buffer, next.tx * world, next.ty * world, size, next.step, next.gifts)
  const canvas = new OffscreenCanvas(size, size)
  canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buffer.buffer), size, size), 0, 0)
  const bitmap = canvas.transferToImageBitmap()
  scope.postMessage({ type: 'tile', generation, key: next.key, bitmap }, [bitmap])
  schedule()
}

function schedule() {
  if (scheduled || queue.length === 0) return
  scheduled = true
  setTimeout(work, 0)
}

scope.addEventListener('message', ({ data }) => {
  if (data.type === 'parse') {
    try {
      const next = JSON.parse(data.text) as TreeSnapshot
      const changes = snapshotChanges({ stats: next.stats, ...known }, next)
      known = next
      scope.postMessage({ type: 'parsed', request: data.request, stats: next.stats, presents: next.presents.join(','), ornaments: next.ornaments.join(','), ...changes }, [])
    }
    catch {
      scope.postMessage({ type: 'parsed', request: data.request, error: true }, [])
    }
  }
  else if (data.type === 'layout') {
    generation = data.generation
    scope.postMessage({ type: 'planned', generation }, [])
    scene = null
    queue = []
    bare = new TreeScene([], [], artRenderer, { newThisChristmas: data.newThisChristmas, counts: data })
  }
  else if (data.type === 'scene') {
    known = { presents: data.presents, ornaments: data.ornaments }
    generation = data.generation
    size = data.tile
    buffer = new Uint32Array(size * size)
    scene = new TreeScene(data.presents, data.ornaments, artRenderer, { newThisChristmas: data.newThisChristmas })
    bare = null
    queue = []
    scope.postMessage({ type: 'ready', generation }, [])
  }
  else if (data.type === 'backdrop' && data.generation === generation && (scene ?? bare)) {
    const pixels = (scene ?? bare)!.rasteriseRect(data.x, data.y, data.width, data.height, data.step, false)
    const canvas = new OffscreenCanvas(data.width, data.height)
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer), data.width, data.height), 0, 0)
    const bitmap = canvas.transferToImageBitmap()
    scope.postMessage({ type: 'backdrop', generation, bitmap, x: data.x, y: data.y, step: data.step }, [bitmap])
  }
  else if (data.type === 'want' && data.generation === generation) {
    queue = data.tiles
    schedule()
  }
})
