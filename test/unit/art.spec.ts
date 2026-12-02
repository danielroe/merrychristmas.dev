import { describe, expect, it } from 'vitest'
import { GIFT_ID_PATTERN } from '../../shared/types/gift'
import {
  CODE_PATTERNS,
  descriptionKey,
  describeGiftInWords,
  giftDescription,
  ORNAMENT_CAPS,
  ORNAMENT_PALETTE_SLOTS,
  ORNAMENT_PATTERNS,
  ORNAMENT_SHAPES,
  PRESENT_BOWS,
  PRESENT_PALETTE_SLOTS,
  PRESENT_PATTERNS,
  PRESENT_RIBBONS,
  PRESENT_SHAPES,
} from '../../shared/utils/art/description'
import {
  branchHalfWidth,
  ornamentPosition,
  ornamentWorld,
  PILE_MAX_DEPTH,
  PILE_MAX_WIDTH,
  presentPosition,
  treeHeightMetres,
  treeLayout,
} from '../../shared/utils/art/layout'
import { pixelRenderer } from '../../shared/utils/art/pixel/renderer'
import { ORNAMENT_PALETTES, PRESENT_PALETTES } from '../../shared/utils/art/pixel/palette'
import { hashString } from '../../shared/utils/art/random'
import { pixelTheme } from '../../shared/utils/art/pixel/theme'
import type { ArtRenderer, GiftImage } from '../../shared/utils/art/renderer'
import { themeCss } from '../../shared/utils/art/renderer'
import { KIND_PRESENT, TreeScene } from '../../shared/utils/art/scene'
import { artRenderer } from '../../shared/utils/art/style'

function testId(n: number): string {
  const a = hashString(`a${n}`).toString(16).padStart(8, '0')
  const b = hashString(`b${n}`).toString(16).padStart(8, '0')
  const c = hashString(`c${n}`).toString(16).padStart(8, '0')
  return (a + b + c).slice(0, 20)
}

const IDS = Array.from({ length: 10_000 }, (_, i) => testId(i))
const KINDS = ['present', 'ornament'] as const

function counts<T>(values: T[]): Map<T, number> {
  const map = new Map<T, number>()
  for (const v of values) map.set(v, (map.get(v) ?? 0) + 1)
  return map
}

function imageKey(image: GiftImage): string {
  return `${image.width}x${image.height}:${image.paths.map(p => p.color + p.d).join('|')}`
}

describe('gift description', () => {
  it('uses valid public IDs in these tests', () => {
    expect(IDS.every(id => GIFT_ID_PATTERN.test(id))).toBe(true)
    expect(new Set(IDS).size).toBe(IDS.length)
  })

  it('is the same for the same ID and kind', () => {
    for (const id of IDS.slice(0, 500)) {
      for (const kind of KINDS) {
        expect(giftDescription(id, kind)).toEqual(giftDescription(id, kind))
        expect(presentPosition(id)).toEqual(presentPosition(id))
        expect(ornamentPosition(id)).toEqual(ornamentPosition(id))
      }
    }
  })

  it('keeps known IDs looking the same between releases', () => {
    expect(giftDescription('0123456789abcdef0123', 'present')).toMatchInlineSnapshot(`
      {
        "bow": "star",
        "height": 0.21992801828309894,
        "kind": "present",
        "lid": false,
        "palette": "midnight",
        "pattern": "braces",
        "ribbon": "vertical",
        "shape": "hatbox",
        "size": "medium",
        "width": 0.252132250694558,
      }
    `)
    expect(giftDescription('0123456789abcdef0123', 'ornament')).toMatchInlineSnapshot(`
      {
        "cap": "gold",
        "kind": "ornament",
        "palette": "sky",
        "pattern": "plain",
        "shape": "icicle",
        "size": "small",
      }
    `)
    expect(presentPosition('0123456789abcdef0123')).toMatchInlineSnapshot(`
      {
        "u": 0.909961631288752,
        "v": 0.15335360425524414,
      }
    `)
    expect(ornamentPosition('0123456789abcdef0123')).toMatchInlineSnapshot(`
      {
        "u": -0.23828977346420288,
        "v": 0.33247616097626687,
      }
    `)
  })

  it('gives presents and ornaments with the same ID unrelated positions', () => {
    const same = IDS.slice(0, 1000).filter(id => Math.abs(presentPosition(id).u - ornamentPosition(id).u) < 1e-9)
    expect(same).toHaveLength(0)
  })

  it('uses every present trait across 10,000 IDs, with no value dominating', () => {
    const all = IDS.map(id => giftDescription(id, 'present')).filter(d => d.kind === 'present')
    const check = (values: string[], expected: readonly string[]) => {
      const c = counts(values)
      expect([...c.keys()].sort()).toEqual([...expected].sort())
      for (const n of c.values()) expect(n).toBeLessThan((values.length / expected.length) * 2)
    }
    check(all.map(d => d.shape), PRESENT_SHAPES)
    check(all.map(d => d.pattern), PRESENT_PATTERNS)
    check(all.map(d => d.palette), PRESENT_PALETTE_SLOTS)
    check(all.map(d => d.ribbon), PRESENT_RIBBONS)
    check(all.map(d => d.bow), PRESENT_BOWS)
    for (const d of all) {
      expect(d.width).toBeGreaterThanOrEqual(0)
      expect(d.width).toBeLessThan(1)
    }
  })

  it('uses every ornament trait across 10,000 IDs, with no value dominating', () => {
    const all = IDS.map(id => giftDescription(id, 'ornament')).filter(d => d.kind === 'ornament')
    const check = (values: string[], expected: readonly string[]) => {
      const c = counts(values)
      expect([...c.keys()].sort()).toEqual([...expected].sort())
      for (const n of c.values()) expect(n).toBeLessThan((values.length / expected.length) * 2.2)
    }
    check(all.map(d => d.shape), ORNAMENT_SHAPES)
    check(all.map(d => d.pattern), ORNAMENT_PATTERNS)
    check(all.map(d => d.palette), ORNAMENT_PALETTE_SLOTS)
    check(all.map(d => d.cap), ORNAMENT_CAPS)
  })

  it('wraps about one present in six in developer paper, named in words', () => {
    const all = IDS.map(id => giftDescription(id, 'present')).filter(d => d.kind === 'present')
    const code = all.filter(d => (CODE_PATTERNS as readonly string[]).includes(d.pattern))
    expect(code.length / all.length).toBeGreaterThan(1 / 6 - 0.02)
    expect(code.length / all.length).toBeLessThan(1 / 6 + 0.02)
    expect(new Set(code.map(d => d.pattern))).toEqual(new Set(CODE_PATTERNS))
    const words: Record<string, string> = { braces: 'curly braces', brackets: 'square brackets', semicolons: 'semicolons', arrows: 'arrows', angles: 'angle brackets', hashes: 'hash signs', asterisks: 'asterisks' }
    for (const d of code.slice(0, 200)) expect(describeGiftInWords(d)).toContain(`printed with ${words[d.pattern]}`)
  })

  it('describes thousands of distinct gifts across 10,000 IDs', () => {
    expect(new Set(IDS.map(id => descriptionKey(giftDescription(id, 'present')))).size).toBeGreaterThan(9000)
    expect(new Set(IDS.map(id => descriptionKey(giftDescription(id, 'ornament')))).size).toBeGreaterThan(400)
  })

  it('describes every gift in words', () => {
    for (const id of IDS.slice(0, 500)) {
      expect(describeGiftInWords(giftDescription(id, 'present'))).toMatch(/^A [a-z ]+ in [a-z ]+ wrapping/)
      expect(describeGiftInWords(giftDescription(id, 'ornament'))).toMatch(/^A [a-z ]+ ornament/)
    }
  })
})

describe('gift positions', () => {
  it('stay inside the unit ranges', () => {
    for (const id of IDS) {
      const o = ornamentPosition(id)
      expect(o.u).toBeGreaterThanOrEqual(-1)
      expect(o.u).toBeLessThanOrEqual(1)
      expect(o.v).toBeGreaterThan(0)
      expect(o.v).toBeLessThan(1)
      const p = presentPosition(id)
      expect(p.u).toBeGreaterThanOrEqual(0)
      expect(p.u).toBeLessThan(1)
      expect(p.v).toBeGreaterThanOrEqual(0)
      expect(p.v).toBeLessThan(1)
    }
  })

  it('hang every ornament on the branches, whatever the size of the tree', () => {
    for (const count of [1, 100, 20_000]) {
      const layout = treeLayout(10, count)
      for (const id of IDS) {
        const p = ornamentWorld(ornamentPosition(id), layout)
        expect(Math.abs(p.x)).toBeLessThanOrEqual(branchHalfWidth(layout, p.y) + 2)
        expect(p.y).toBeLessThanOrEqual(layout.branchHeight)
      }
    }
  })

  it('keep a gift in the same place on the tree and pile when other gifts are added', () => {
    const mine = IDS[42]!
    const small = treeLayout(10, 11)
    const large = treeLayout(5000, 2901)
    const before = ornamentWorld(ornamentPosition(mine), small)
    const after = ornamentWorld(ornamentPosition(mine), large)
    expect(before.y / small.branchHeight).toBeCloseTo(after.y / large.branchHeight, 1)
    for (const other of IDS.slice(100, 400)) {
      const a = ornamentWorld(ornamentPosition(other), small)
      const b = ornamentWorld(ornamentPosition(other), large)
      if (Math.abs(a.y - before.y) > 2) expect(Math.sign(a.y - before.y)).toBe(Math.sign(b.y - after.y))
      if (Math.abs(a.x - before.x) > 2) expect(Math.sign(a.x - before.x)).toBe(Math.sign(b.x - after.x))
    }
  })
})

describe('the pile of presents', () => {
  const scenes = new Map<number, TreeScene>()
  const ornamentsFor = (count: number) => Array.from({ length: Math.round(count * 0.4) + 80 }, (_, i) => testId(100_000 + i))
  const pile = (count: number) => {
    let scene = scenes.get(count)
    if (!scene) {
      scene = new TreeScene(Array.from({ length: count }, (_, i) => testId(200_000 + i)), ornamentsFor(count), artRenderer)
      scenes.set(count, scene)
    }
    return scene
  }
  const presents = (scene: TreeScene) => Array.from({ length: scene.size }, (_, i) => i).filter(i => scene.kind[i] === KIND_PRESENT)
  const base = (scene: TreeScene, i: number) => scene.top[i]! + scene.height[i]!
  const onGround = (scene: TreeScene, i: number) => base(scene, i) >= scene.layout.groundY - 2

  it('puts every present on the ground or on top of another present', () => {
    for (const count of [1, 5, 40, 500, 50_000]) {
      const scene = pile(count)
      const list = presents(scene)
      expect(list).toHaveLength(count)
      const cells = new Map<number, number[]>()
      for (const j of list) {
        for (let cx = Math.floor(scene.left[j]! / 16); cx <= Math.floor((scene.left[j]! + scene.width[j]!) / 16); cx++) {
          for (let cy = Math.floor(scene.top[j]! / 16); cy <= Math.floor(base(scene, j) / 16); cy++) {
            const key = cx * 100_000 + cy
            cells.set(key, [...(cells.get(key) ?? []), j])
          }
        }
      }
      for (const i of list) {
        if (onGround(scene, i)) continue
        const x = scene.left[i]! + scene.width[i]! / 2
        const b = base(scene, i)
        const under = (cells.get(Math.floor(x / 16) * 100_000 + Math.floor(b / 16)) ?? []).filter(j => j !== i
          && Math.abs(x - (scene.left[j]! + scene.width[j]! / 2)) <= scene.width[j]! / 2 - 1
          && scene.top[j]! <= b && b <= scene.top[j]! + scene.height[j]! / 2)
        expect(under.length, `${count}: ${scene.ids[i]} floats`).toBeGreaterThan(0)
      }
    }
  })

  it('lays a small pile flat on the ground around the foot of the tree', () => {
    for (const count of [1, 5, 40]) {
      const scene = pile(count)
      for (const i of presents(scene)) {
        expect(onGround(scene, i), `${count}`).toBe(true)
        expect(Math.abs(scene.left[i]! + scene.width[i]! / 2)).toBeLessThanOrEqual(scene.layout.pileRadius)
      }
    }
  })

  it('heaps a big pile up without sinking into the ground or covering the lowest branches', () => {
    const scene = pile(50_000)
    const { groundY, pileDepth, branchHeight } = scene.layout
    let stacked = 0
    for (const i of presents(scene)) {
      expect(base(scene, i)).toBeLessThanOrEqual(groundY + pileDepth + 1)
      expect(scene.top[i]!).toBeGreaterThanOrEqual(branchHeight - 8)
      if (!onGround(scene, i)) stacked++
    }
    expect(stacked).toBeGreaterThan(10_000)
  })

  /** The median share of a present's image that the presents in front of it cover. */
  function coveredShare(scene: TreeScene): number {
    const list = presents(scene).sort((a, b) => scene.rank[a]! - scene.rank[b]!)
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const i of list) {
      x0 = Math.min(x0, scene.left[i]!)
      y0 = Math.min(y0, scene.top[i]!)
      x1 = Math.max(x1, scene.left[i]! + scene.width[i]!)
      y1 = Math.max(y1, base(scene, i))
    }
    const w = x1 - x0
    const front = new Int32Array(w * (y1 - y0)).fill(-1)
    const area = new Float64Array(scene.size)
    for (const i of list) {
      const { width, height, data } = scene.rasteriser.giftPixels(i)
      let n = 0
      for (let y = 0; y < height; y++) {
        const row = (scene.top[i]! - y0 + y) * w + scene.left[i]! - x0
        for (let x = 0; x < width; x++) {
          if (data[y * width + x] === 0) continue
          n++
          front[row + x] = i
        }
      }
      area[i] = n
    }
    const shown = new Float64Array(scene.size)
    for (const i of front) if (i >= 0) shown[i]!++
    const covered = list.map(i => 1 - shown[i]! / area[i]!).sort((a, b) => a - b)
    return covered[covered.length >> 1]!
  }

  it('spreads a big pile further out and forward than a small one, so more of each present shows, but no wider than the tree allows', () => {
    const scene = pile(50_000)
    const small = pile(500)
    expect(coveredShare(scene)).toBeLessThan(coveredShare(small) - 0.1)
    for (const { layout } of [scene, small]) {
      expect(layout.pileRadius).toBeLessThanOrEqual(layout.tiers.at(-1)!.half * PILE_MAX_WIDTH + 1)
      expect(layout.pileDepth).toBeLessThanOrEqual(layout.pileRadius * PILE_MAX_DEPTH + 1)
    }
    expect(scene.layout.pileRadius / scene.layout.tiers.at(-1)!.half).toBeGreaterThan(small.layout.pileRadius / small.layout.tiers.at(-1)!.half)
    expect(scene.layout.pileDepth / scene.layout.pileRadius).toBeGreaterThan(small.layout.pileDepth / small.layout.pileRadius)
  })

  it('heaps a small pile up at the foot of the tree rather than spreading it forward', () => {
    const { layout } = pile(500)
    expect(layout.pileHeight).toBeGreaterThanOrEqual(layout.trunkHeight - 20)
    expect(layout.pileDepth).toBeLessThan(layout.pileRadius * 0.1)
  })

  it('moves presents a pixel or so, never a jump, when another arrives', () => {
    for (const count of [5, 40, 500, 5000]) {
      const a = pile(count)
      const b = new TreeScene([...presents(a).map(i => a.ids[i]!), testId(300_000)], ornamentsFor(count), artRenderer)
      for (const i of presents(a)) {
        const j = b.indexOf(a.ids[i]!)
        expect(Math.hypot(a.left[i]! - b.left[j]!, a.top[i]! - b.top[j]!), `${count}`).toBeLessThanOrEqual(2)
      }
    }
  })

  it('places presents the same whatever order the IDs arrive in', () => {
    const scene = pile(500)
    const ids = presents(scene).map(i => scene.ids[i]!)
    const shuffled = new TreeScene([...ids].reverse(), ornamentsFor(500), artRenderer)
    for (const i of presents(scene)) {
      const j = shuffled.indexOf(scene.ids[i]!)
      expect([shuffled.left[j], shuffled.top[j]]).toEqual([scene.left[i], scene.top[i]])
    }
  })
})

describe('tree layout', () => {
  it('grows taller as ornaments are added', () => {
    const heights = [0, 1, 10, 100, 1000, 20_000].map(n => treeLayout(0, n).totalHeight)
    for (let i = 1; i < heights.length; i++) expect(heights[i]).toBeGreaterThan(heights[i - 1]!)
    expect(treeHeightMetres(treeLayout(0, 20_000))).toBeGreaterThan(25)
    expect(treeHeightMetres(treeLayout(0, 1))).toBeLessThan(2)
  })
})

describe('tree scene', () => {
  const scene = new TreeScene(IDS.slice(0, 2000), IDS.slice(2000, 3000), artRenderer)

  it('finds each gift by ID and by a point it covers', () => {
    for (const k of [0, 10, 500, 2500]) {
      const index = scene.indexOf(scene.ids[k]!)
      expect(index).toBe(k)
      let point: [number, number] | undefined
      for (let y = 0; y < scene.height[index]! && !point; y++) {
        for (let x = 0; x < scene.width[index]! && !point; x++) {
          if (scene.rasteriser.covers(index, x, y)) point = [scene.left[index]! + x, scene.top[index]! + y]
        }
      }
      const hit = scene.hitTest(point![0], point![1])
      expect(hit).not.toBe(-1)
      expect(scene.rank[hit]!).toBeGreaterThanOrEqual(scene.rank[index]!)
      expect(scene.rasteriser.covers(hit, point![0] - scene.left[hit]!, point![1] - scene.top[hit]!)).toBe(true)
    }
    expect(scene.hitTest(-100_000, -100_000)).toBe(-1)
    expect(scene.indexOf('00000000000000000000')).toBe(-1)
  })

  it('draws the same scene whatever order the IDs arrive in', () => {
    const presents = IDS.slice(0, 2000)
    const ornaments = IDS.slice(2000, 3000)
    const shuffled = new TreeScene([...presents].reverse(), [...ornaments].sort(), artRenderer)
    expect(Array.from(shuffled.order, i => shuffled.ids[i])).toEqual(Array.from(scene.order, i => scene.ids[i]))
    const a = new Uint32Array(128 * 128)
    const b = new Uint32Array(128 * 128)
    scene.rasterise(a, -64, scene.layout.groundY - 64, 128, 1)
    shuffled.rasterise(b, -64, shuffled.layout.groundY - 64, 128, 1)
    expect(b).toEqual(a)
  })

  it('steps from gift to gift with the arrow keys', () => {
    const start = scene.nearest(0, scene.layout.branchHeight / 2)
    const right = scene.neighbour(start, 1, 0)
    expect(right).not.toBe(start)
    expect(scene.centreOf(right).x).toBeGreaterThan(scene.centreOf(start).x)
    const down = scene.neighbour(start, 0, 1)
    expect(scene.centreOf(down).y).toBeGreaterThan(scene.centreOf(start).y)
  })
})

describe.each([['active', artRenderer], ['pixel', pixelRenderer]] as [string, ArtRenderer][])('%s renderer', (_, renderer) => {
  it('draws the same image for the same description', () => {
    for (const id of IDS.slice(0, 300)) {
      for (const kind of KINDS) {
        expect(imageKey(renderer.giftImage(giftDescription(id, kind)))).toBe(imageKey(renderer.giftImage(giftDescription(id, kind))))
      }
    }
  })

  it('draws images at the size it reports to the scene', () => {
    for (const id of IDS.slice(0, 2000)) {
      for (const kind of KINDS) {
        const d = giftDescription(id, kind)
        const image = renderer.giftImage(d)
        expect({ width: image.width, height: image.height }).toEqual(renderer.giftSize(d))
        expect(image.width).toBeLessThanOrEqual(48)
        expect(image.height).toBeLessThanOrEqual(48)
        expect(image.paths.length).toBeGreaterThan(0)
      }
    }
  })

  it('draws visibly different gifts for different IDs', () => {
    expect(new Set(IDS.slice(0, 2000).map(id => imageKey(renderer.giftImage(giftDescription(id, 'present'))))).size).toBeGreaterThan(1800)
    expect(new Set(IDS.slice(0, 2000).map(id => imageKey(renderer.giftImage(giftDescription(id, 'ornament'))))).size).toBeGreaterThan(300)
  })

  it('draws a distinct icon for each row of the stats', () => {
    const icons = (['light', 'present', 'ornament', 'tree'] as const).map(icon => renderer.statIcon(icon))
    for (const image of icons) {
      expect(image.width).toBeGreaterThan(4)
      expect(image.height).toBeGreaterThan(4)
      expect(image.width).toBeLessThanOrEqual(20)
      expect(image.height).toBeLessThanOrEqual(20)
      for (const path of image.paths) expect(path.color).toMatch(/^#[0-9a-f]{6}$/)
    }
    expect(new Set(icons.map(imageKey)).size).toBe(4)
  })

  it('draws a small picture for an anonymous gift from Santa', () => {
    const image = renderer.santaImage()
    expect(image.width).toBeGreaterThan(4)
    expect(image.width).toBeLessThanOrEqual(16)
    expect(image.height).toBeLessThanOrEqual(16)
    expect(image.paths.length).toBeGreaterThan(1)
    for (const path of image.paths) expect(path.color).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('draws part of a scene as vector paths for OG images', () => {
    const scene = new TreeScene(IDS.slice(0, 60), IDS.slice(60, 130), renderer)
    const image = renderer.sceneImage(scene, { x: -120, y: scene.layout.groundY - 160, width: 240, height: 180 }, 2)
    expect(image.width).toBeGreaterThan(0)
    expect(image.width / image.height).toBeCloseTo(240 / 180, 1)
    expect(image.paths.length).toBeGreaterThan(5)
    for (const path of image.paths) expect(path.color).toMatch(/^#[0-9a-f]{6}$/)
  })

  it('draws every level of detail without leaving holes', () => {
    const scene = new TreeScene(IDS.slice(0, 2000), IDS.slice(2000, 3000), renderer)
    for (const step of [1, 2, 3, 16]) {
      const out = new Uint32Array(64 * 64)
      scene.rasterise(out, -200, scene.layout.groundY - 100, 64, step)
      expect(out.every(c => c !== 0)).toBe(true)
    }
  })
})

describe('pixel renderer', () => {
  it('has a colour for every palette slot', () => {
    expect(PRESENT_PALETTES.map(p => p.name).sort()).toEqual([...PRESENT_PALETTE_SLOTS].sort())
    expect(ORNAMENT_PALETTES.map(p => p.name).sort()).toEqual([...ORNAMENT_PALETTE_SLOTS].sort())
  })

  it('outlines the tag with a stepped notch at either end, mirrored', () => {
    const points = (clip: string) => clip.slice('polygon('.length, -1).split(', ')
    const left = points(pixelTheme.tag.clip('left', '3px'))
    expect(left).toHaveLength(16)
    expect(left.slice(0, 5)).toEqual(['calc(3px * 4) 0', '100% 0', '100% 100%', 'calc(3px * 4) 100%', 'calc(3px * 4) calc(100% - 3px * 1)'])
    const mirror = (point: string) => {
      const x = point.startsWith('calc(') ? point.slice(0, point.indexOf(')') + 1) : point.split(' ')[0]!
      const flipped = x === '0' ? '100%' : x === '100%' ? '0' : x.replace('calc(', 'calc(100% - ')
      return flipped + point.slice(x.length)
    }
    expect(points(pixelTheme.tag.clip('right', '3px'))).toEqual(left.map(mirror))
    expect(themeCss(pixelTheme)).toContain(`--clip-tag-left:${pixelTheme.tag.clip('left', 'var(--unit)')}`)
    expect(themeCss(pixelTheme)).toContain('--tag-notch:calc(var(--unit) * 4)')
  })

  it('keeps known IDs drawing the same between releases', () => {
    expect(hashString(imageKey(pixelRenderer.giftImage(giftDescription('ffffffffffffffffffff', 'present'))))).toMatchInlineSnapshot(`1153370855`)
    expect(hashString(imageKey(pixelRenderer.giftImage(giftDescription('ffffffffffffffffffff', 'ornament'))))).toMatchInlineSnapshot(`1716258015`)
  })
})
