import { createError, defineHandler } from 'nuxt/server'
import type { Gift, GiftPage, GiftParty, OpenOrnament, OpenPresent, PersonGiftPage, SenderPresents, TreeSnapshot } from '#shared/types/gift'
import { GIFT_ID_PATTERN, SENDER_PRESENTS_PAGE_OVERFLOW, SENDER_PRESENTS_PAGE_SIZE } from '#shared/types/gift'
import { isGitHubLogin } from '#shared/utils/account/validation'
import { ORNAMENT_MESSAGES } from '#shared/utils/ornament-messages'
import type { OrnamentMessageKey } from '#shared/utils/ornament-messages'
import { hashString, mix32 } from '#shared/utils/art/random'
import { renderTreeForTerminal } from '#shared/utils/art/terminal'
import { getPageOf } from '#shared/utils/paging'
import type { PageCursor } from '#shared/utils/paging'
import { getStarDay, pickStar } from '#shared/utils/star'
import type { StarCandidate } from '#shared/utils/star'

const PRESETS: Record<string, [presents: number, ornaments: number]> = {
  empty: [0, 0],
  one: [1, 0],
  small: [120, 80],
  medium: [2000, 1000],
  large: [50_000, 20_000],
}

const MAX_ITEMS = 200_000
const DAY = 24 * 60 * 60 * 1000
const PLACED_FROM = Date.UTC(2026, 11, 1)
const PLACED_DAYS = 24

/** A placement date truncated to midnight UTC, as the API sends it. */
function placedOn(index: number, count: number): string {
  return new Date(PLACED_FROM + Math.floor((index / Math.max(1, count)) * PLACED_DAYS) * DAY).toISOString()
}

const RECIPIENT_USERS = [
  'tinsel-dev', 'mistletoe', 'pinecone-js', 'holly-berry', 'nutcracker', 'snowdrift',
  'figgy', 'gingerbread', 'icicle-css', 'evergreen-ts', 'yule-log', 'frosty-bytes',
  'a-maintainer-with-a-very-long-login-nam', 'z', 'q-bert', 'sleigh-bells',
]
const RECIPIENT_ORGS = ['north-pole-labs', 'reindeer-games', 'the-open-source-collective-of-long-nam', 'workshop-tools']
const SENDERS = [
  'cocoa-lover', 'mitten', 'scarf-wearer', 'candlelight', 'carol-singer', 'wreath-maker',
  'sledging', 'chestnut', 'snow-angel', 'stocking', 'a-sender-whose-login-is-also-very-lon', 'x1',
]
const MESSAGE_KEYS = Object.keys(ORNAMENT_MESSAGES) as OrnamentMessageKey[]

interface Dataset {
  snapshot: TreeSnapshot
  byId: Map<string, Gift>
  /** Every gift, in ID order, which carries no meaning. */
  listed: Gift[]
}

const cache = new Map<string, Dataset>()

function fixtureId(kind: string, index: number): string {
  const seed = hashString(`fixture:${kind}`)
  const a = mix32(seed ^ Math.imul(index + 1, 0x9E3779B1))
  const b = mix32(a ^ 0x85EBCA6B)
  const c = mix32(b ^ index)
  return (a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0') + c.toString(16).padStart(8, '0')).slice(0, 20)
}

function party(login: string, type: GiftParty['type']): GiftParty {
  return { login, type, avatarUrl: `/_fixtures/avatars/${login}.svg` }
}

function recipient(h: number): GiftParty {
  return (h & 7) < 2
    ? party(RECIPIENT_ORGS[(h >>> 3) % RECIPIENT_ORGS.length]!, 'Organization')
    : party(RECIPIENT_USERS[(h >>> 3) % RECIPIENT_USERS.length]!, 'User')
}

function sender(h: number): GiftParty {
  return party(SENDERS[(h >>> 11) % SENDERS.length]!, 'User')
}

function parseSize(size: string): [number, number, number?] | undefined {
  if (PRESETS[size]) return PRESETS[size]
  const match = /^(\d+)x(\d+)(?:x(\d+))?$/.exec(size)
  if (!match) return undefined
  const presents = Number(match[1])
  const ornaments = Number(match[2])
  const fresh = match[3] === undefined ? undefined : Number(match[3])
  if (presents > MAX_ITEMS || ornaments > MAX_ITEMS || (fresh !== undefined && fresh > presents)) return undefined
  return [presents, ornaments, fresh]
}

function buildDataset(presentCount: number, ornamentCount: number, freshCount?: number): Dataset {
  const byId = new Map<string, Gift>()
  const presents: string[] = []
  const ornaments: string[] = []
  let newThisChristmas = 0

  for (let i = 0; i < presentCount; i++) {
    const id = fixtureId('present', i)
    const h = mix32(hashString(id))
    const placedAt = placedOn(i, presentCount)
    const isNew = freshCount === undefined ? (h >>> 4) % 6 === 0 : i < freshCount
    if (isNew) newThisChristmas++
    const anonymous = i !== 0 && h % 5 === 0
    presents.push(id)
    byId.set(id, anonymous
      ? { id, kind: 'present', placedAt, anonymous: true, to: recipient(h) }
      : {
          id,
          kind: 'present',
          placedAt,
          anonymous: false,
          to: recipient(h),
          from: sender(h),
          since: isNew ? 2026 : 2015 + ((h >>> 16) % 12),
          isNew,
        })
  }

  for (let i = 0; i < ornamentCount; i++) {
    const id = fixtureId('ornament', i)
    const h = mix32(hashString(id))
    const placedAt = placedOn(i, ornamentCount)
    const anonymous = i !== 0 && h % 4 === 0
    ornaments.push(id)
    byId.set(id, anonymous
      ? { id, kind: 'ornament', placedAt, anonymous: true, to: recipient(h), message: MESSAGE_KEYS[(h >>> 20) % MESSAGE_KEYS.length]! }
      : {
          id,
          kind: 'ornament',
          placedAt,
          anonymous: false,
          to: recipient(h),
          from: sender(h),
          message: MESSAGE_KEYS[(h >>> 20) % MESSAGE_KEYS.length]!,
        })
  }

  const byIdOrder = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  presents.sort(byIdOrder)
  ornaments.sort(byIdOrder)
  return {
    snapshot: { stats: { presents: presentCount, ornaments: ornamentCount, newThisChristmas }, presents, ornaments },
    byId,
    listed: [...byId.values()].sort((a, b) => byIdOrder(a.id, b.id)),
  }
}

function dataset(size: string): Dataset {
  let data = cache.get(size)
  if (!data) {
    const counts = parseSize(size)
    if (!counts) throw createError({ status: 404, statusText: 'Unknown fixture size' })
    data = buildDataset(...counts)
    if (cache.size >= 4) cache.delete(cache.keys().next().value!)
    cache.set(size, data)
  }
  return data
}

function listGifts(data: Dataset, query: URLSearchParams): GiftPage {
  const kind = query.get('kind')
  const q = query.get('q')?.trim().toLowerCase()
  const limit = Math.min(100, Math.max(1, Number(query.get('limit') ?? 20) || 20))
  if (kind && kind !== 'present' && kind !== 'ornament') throw createError({ status: 400, statusText: 'Invalid kind' })
  const matches = data.listed.filter((gift) => {
    if (kind && gift.kind !== kind) return false
    if (!q) return true
    return gift.to.login.toLowerCase().includes(q) || (!gift.anonymous && gift.from.login.toLowerCase().includes(q))
  })
  return getPageOf(matches, fixtureCursor(query), { size: limit })
}

/** The star of the day the API would draw, with the fixtures' placement dates standing in for publication. */
function treeStar(data: Dataset): GiftParty | null {
  const day = getStarDay(new Date())
  const candidates = new Map<string, StarCandidate>()
  for (const gift of data.listed) {
    const firstAt = new Date(gift.placedAt)
    if (firstAt >= day) continue
    const known = candidates.get(gift.to.login)
    if (!known || firstAt < known.firstAt) candidates.set(gift.to.login, { key: gift.to.login, party: gift.to, firstAt })
  }
  return pickStar([...candidates.values()], day)
}

function senderPresents(data: Dataset, login: string, query: URLSearchParams): SenderPresents | undefined {
  const open = data.listed.filter((gift): gift is OpenPresent => gift.kind === 'present' && !gift.anonymous && gift.from.login.toLowerCase() === login.toLowerCase())
  const ornaments = data.listed.filter((gift): gift is OpenOrnament => gift.kind === 'ornament' && !gift.anonymous && gift.from.login.toLowerCase() === login.toLowerCase())
  const from = open[0]?.from ?? ornaments[0]?.from
  if (!from) return undefined
  const sizing = { size: SENDER_PRESENTS_PAGE_SIZE, overflow: SENDER_PRESENTS_PAGE_OVERFLOW }
  const presentPage = getPageOf(open, fixtureCursor(query, 'presents-'), sizing)
  const ornamentPage = getPageOf(ornaments, fixtureCursor(query, 'ornaments-'), sizing)
  return {
    sender: from,
    total: open.length,
    presents: presentPage.items,
    presentPosition: presentPage.position,
    ornamentTotal: ornaments.length,
    ornaments: ornamentPage.items,
    ornamentPosition: ornamentPage.position,
  }
}

/** The `after` and `before` cursors of a list, under an optional prefix, as the API takes them. */
function fixtureCursor(query: URLSearchParams, prefix = ''): PageCursor {
  const cursor: PageCursor = {}
  for (const side of ['after', 'before'] as const) {
    const value = query.get(`${prefix}${side}`)
    if (value === null) continue
    if (!GIFT_ID_PATTERN.test(value)) throw createError({ status: 400, statusText: `Invalid ${prefix}${side}` })
    cursor[side] = value
  }
  return cursor
}

/** One recipient's gifts in the shape `GET /api/people/:login` returns them. */
function personPage(data: Dataset, login: string, query: URLSearchParams): PersonGiftPage {
  const limit = Math.min(100, Math.max(1, Number(query.get('limit') ?? 20) || 20))
  const matches = data.listed.filter(gift => gift.to.login.toLowerCase() === login.toLowerCase())
  if (matches.length === 0) throw createError({ status: 404, statusText: 'Person not found' })
  const person = matches[0]!.to
  const { items, position } = getPageOf(matches, fixtureCursor(query), { size: limit })
  return {
    login: person.login,
    person: matches.some(gift => gift.kind === 'present')
      ? { ...person, hasSponsorsListing: true }
      : person,
    summary: {
      presents: matches.filter(gift => gift.kind === 'present').length,
      ornaments: matches.filter(gift => gift.kind === 'ornament').length,
    },
    items,
    position,
  }
}

function avatar(login: string): Response {
  const h = hashString(login)
  const colours = ['#d6384b', '#efb43c', '#2e6cbd', '#1a8781', '#682c85', '#c4673a', '#379554']
  const fg = colours[h % colours.length]
  let rects = ''
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 3; x++) {
      if ((mix32(h + y * 3 + x) & 1) === 0) continue
      rects += `<rect x="${x + 1}" y="${y + 1}" width="1" height="1"/>`
      if (x < 2) rects += `<rect x="${5 - x}" y="${y + 1}" width="1" height="1"/>`
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 7 7" shape-rendering="crispEdges"><rect width="7" height="7" fill="#f2e4c2"/><g fill="${fg}">${rects}</g></svg>`
  return new Response(svg, { headers: { 'content-type': 'image/svg+xml' } })
}

/**
 * Fixtures for the tree scene, under `/_fixtures/`, for pointing a development server at a
 * dataset and for the browser tests to serve one from a build.
 *
 * Served in development, and in a build only when the server sets `NUXT_FIXTURES=1`.
 *
 * - `/_fixtures/api/<size>/tree`, `/tree/stats`, `/gifts`, `/gifts/<id>`, `/senders/<login>` and `/people/<login>` follow the gift API contract.
 *   `<size>` is a preset (`empty`, `one`, `small`, `medium`, `large`), `<presents>x<ornaments>`,
 *   or `<presents>x<ornaments>x<new>` to set how many presents are new this Christmas.
 * - `/_fixtures/api/<size>/terminal` renders the dataset as the text `curl` gets, which the
 *   screenshot script uses for the README's terminal image.
 * - `/_fixtures/avatars/<login>.svg` serves a generated avatar.
 */
export default defineHandler((event) => {
  if (!import.meta.dev && process.env.NUXT_FIXTURES !== '1') {
    throw createError({ status: 404 })
  }
  const segments = event.url.pathname.replace(/^\/_fixtures\//, '').split('/').map(decodeURIComponent)
  if (segments[0] === 'avatars' && segments.length === 2 && segments[1]!.endsWith('.svg')) {
    return avatar(segments[1]!.slice(0, -4))
  }
  if (segments[0] !== 'api' || segments.length < 3) throw createError({ status: 404 })
  const data = dataset(segments[1]!)
  const [, , resource, id, ...rest] = segments
  if (resource === 'terminal' && id === undefined) {
    const text = `${renderTreeForTerminal(data.snapshot, { colour: !event.url.searchParams.has('plain') })}\n`
    return new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  if (resource === 'tree' && id === undefined) return data.snapshot
  if (resource === 'tree' && id === 'stats' && rest.length === 0) return data.snapshot.stats
  if (resource === 'tree' && id === 'star' && rest.length === 0) return { star: treeStar(data) }
  if (resource === 'gifts' && id === undefined) return listGifts(data, event.url.searchParams)
  if (resource === 'gifts' && id !== undefined && rest.length === 0) {
    const gift = GIFT_ID_PATTERN.test(id) ? data.byId.get(id) : undefined
    if (!gift) throw createError({ status: 404, statusText: 'Gift not found' })
    return gift
  }
  if (resource === 'senders' && id !== undefined && rest.length === 0) {
    const found = senderPresents(data, id, event.url.searchParams)
    if (!found) throw createError({ status: 404, statusText: 'Sender not found' })
    return found
  }
  if (resource === 'people' && id !== undefined && rest.length === 0) {
    if (!isGitHubLogin(id)) throw createError({ status: 404, statusText: 'Person not found' })
    return personPage(data, id, event.url.searchParams)
  }
  throw createError({ status: 404 })
})
