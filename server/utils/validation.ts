import { createError } from 'nuxt/server'
import { isGiftId, isGitHubLogin, isPersonSearchTerm, MAX_PRESENTS_PER_REQUEST, MAX_REPO_PAGES } from '../../shared/utils/account/validation'
import { isEcosystem, isEcosystemPackageName } from '../../shared/utils/discovery/ecosystems'
import type { ParsedPackage } from '../../shared/utils/discovery/lockfile/types'
import { MAX_SCAN_PACKAGES } from '../../shared/utils/discovery/types'
import { CUSTOM_MESSAGE_FALLBACK, customMessageProblem, isOrnamentMessageKey, normaliseCustomMessage } from '../../shared/utils/ornament-messages'
import type { ResultCardRequest } from '../../shared/utils/result-card'
import { isRepoFullName, MAX_CARD_CANDIDATES, MAX_CARD_PACKAGES, MAX_CARD_PEOPLE, uniqueLogins } from '../../shared/utils/result-card'
import type { SenderPages } from '../../shared/types/gift'
import type { PageCursor } from '../../shared/utils/paging'
import type { GiftQuery, PersonGiftQuery } from './gifts'
import type { HangOrnamentRequest } from './ornaments'
import type { PlacePresentRecipient, PlacePresentRequest } from './presents'
import type { Sponsorable } from './sponsorships'

const MAX_GIFT_PAGE_SIZE = 100
const DEFAULT_GIFT_PAGE_SIZE = 50

function invalid(message: string): never {
  throw createError({ status: 400, message })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function single(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string') {
    invalid('Each query parameter may be given once.')
  }
  return value
}

/** Validates the query of `GET /api/account/repos`. */
export function parseRepoPageQuery(query: Record<string, unknown>): number {
  const page = single(query.page)
  if (page === undefined || page === '') {
    return 1
  }
  if (!/^\d{1,4}$/.test(page)) {
    invalid('`page` must be a page number.')
  }
  const count = Number(page)
  if (count < 1 || count > MAX_REPO_PAGES) {
    invalid(`\`page\` must be between 1 and ${MAX_REPO_PAGES}.`)
  }
  return count
}

/** Validates the query of `GET /api/account/repos/search`. */
export function parseRepoSearchQuery(query: Record<string, unknown>): string {
  const q = single(query.q)?.trim() ?? ''
  if (q.length > 100 || !/^[\w./ -]*$/.test(q)) {
    invalid('`q` must be part of a repository name.')
  }
  if (q.length === 1) {
    invalid('`q` must be at least two characters.')
  }
  return q
}

/** Validates the query of `GET /api/account/people/search`, dropping a leading `@`. */
export function parsePersonSearchQuery(query: Record<string, unknown>): string {
  const q = single(query.q)?.trim().replace(/^@/, '') ?? ''
  if (!isPersonSearchTerm(q)) {
    invalid('`q` must be part of a GitHub username.')
  }
  return q
}

/** Validates the query of `GET /api/gifts`. */
export function parseGiftQuery(query: Record<string, unknown>): GiftQuery {
  const kind = single(query.kind)
  const q = single(query.q)
  const cursor = parsePageCursor(query)
  const limit = single(query.limit)

  if (kind !== undefined && kind !== '' && kind !== 'present' && kind !== 'ornament') {
    invalid('`kind` must be `present` or `ornament`.')
  }
  if (q !== undefined && q !== '' && !/^[a-z\d-]{1,39}$/i.test(q)) {
    invalid('`q` must be part of a GitHub login.')
  }
  if (limit !== undefined && (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > MAX_GIFT_PAGE_SIZE)) {
    invalid(`\`limit\` must be between 1 and ${MAX_GIFT_PAGE_SIZE}.`)
  }
  return {
    kind: kind === 'present' || kind === 'ornament' ? kind : undefined,
    q: q ? q.toLowerCase() : undefined,
    cursor,
    limit: limit === undefined ? DEFAULT_GIFT_PAGE_SIZE : Number(limit),
  }
}

/** Validates the query of `GET /api/people/:login`. */
export function parsePersonGiftQuery(query: Record<string, unknown>): PersonGiftQuery {
  const direction = single(query.direction)
  const cursor = parsePageCursor(query)
  const limit = single(query.limit)
  if (direction !== undefined) {
    invalid('`direction` is not accepted.')
  }
  if (limit !== undefined && (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > MAX_GIFT_PAGE_SIZE)) {
    invalid(`\`limit\` must be between 1 and ${MAX_GIFT_PAGE_SIZE}.`)
  }
  return {
    cursor,
    limit: limit === undefined ? DEFAULT_GIFT_PAGE_SIZE : Number(limit),
  }
}

/** Validates a GitHub login route parameter, as a `404` when it is not one. */
export function parseLoginParam(login: string | undefined): string {
  if (!isGitHubLogin(login)) {
    throw createError({ status: 404, message: 'Person not found.' })
  }
  return login
}

/** Validates the body of `POST /api/account/presents`. */
export function parsePlacePresentsBody(body: unknown): PlacePresentRequest[] {
  if (!isRecord(body) || !Array.isArray(body.presents)) {
    invalid('Send `presents`, a list of `{ id, to, anonymous }`.')
  }
  if (body.presents.length === 0 || body.presents.length > MAX_PRESENTS_PER_REQUEST) {
    invalid(`Place between 1 and ${MAX_PRESENTS_PER_REQUEST} presents at a time.`)
  }
  const seen = new Set<string>()
  return body.presents.map((item: unknown) => {
    if (!isRecord(item) || !isGiftId(item.id) || typeof item.anonymous !== 'boolean') {
      invalid('Each present needs an `id` and an `anonymous` flag.')
    }
    if (seen.has(item.id)) {
      invalid('Each present may be listed once.')
    }
    seen.add(item.id)
    if (item.to === undefined) {
      return { id: item.id, anonymous: item.anonymous }
    }
    return { id: item.id, to: parseRecipient(item.to), anonymous: item.anonymous }
  })
}

function parseRecipient(to: unknown): PlacePresentRecipient {
  if (!isRecord(to) || !isAccountId(to.id) || !isGitHubLogin(to.login) || !isAccountType(to.type)) {
    invalid('A present\'s `to` needs the recipient\'s `id`, `login` and `type`.')
  }
  return { id: to.id, login: to.login, type: to.type }
}

/** Validates the body of `POST /api/cards`. */
export function parseCardBody(body: unknown): ResultCardRequest {
  if (!isRecord(body)) {
    invalid('Send the scan\'s `people`, `packages` and `name`.')
  }
  const people = body.people
  const packages = body.packages
  if (!isCount(people, 1, MAX_CARD_PEOPLE) || !isCount(packages, 1, MAX_CARD_PACKAGES)) {
    invalid('`people` and `packages` must be counts from one scan.')
  }
  if (typeof body.name !== 'boolean') {
    invalid('`name` must be true or false.')
  }
  if (body.logins !== undefined) {
    if (!Array.isArray(body.logins) || body.logins.length > MAX_CARD_CANDIDATES || !body.logins.every(isGitHubLogin)) {
      invalid(`\`logins\` must be up to ${MAX_CARD_CANDIDATES} GitHub logins.`)
    }
    if (uniqueLogins(body.logins).length !== body.logins.length) {
      invalid('`logins` must list each person once.')
    }
  }
  if (body.repo !== undefined && !isRepoFullName(body.repo)) {
    invalid('`repo` must be a repository as `owner/name`.')
  }
  if (body.listThanks !== undefined && typeof body.listThanks !== 'boolean') {
    invalid('`listThanks` must be true or false.')
  }
  return {
    people,
    packages,
    name: body.name,
    logins: body.logins,
    listThanks: body.listThanks === true,
    repo: body.repo,
  }
}

function isCount(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

function isAccountId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isAccountType(value: unknown): value is Sponsorable['type'] {
  return value === 'User' || value === 'Organization'
}

/** Validates the route parameters of `GET /api/account/sponsorships/:login`. */
export function parseSponsorableQuery(login: string | undefined, query: Record<string, unknown>): Sponsorable {
  if (!isGitHubLogin(login)) {
    invalid('The login must be a GitHub login.')
  }
  const type = single(query.type)
  if (!isAccountType(type)) {
    invalid('`type` must be `User` or `Organization`.')
  }
  return { login, type }
}

/** Validates the body of `POST /api/account/ornaments`. */
export function parseOrnamentBody(body: unknown): HangOrnamentRequest {
  if (!isRecord(body)) {
    invalid('Send `to`, `message` and `anonymous`.')
  }
  if (!isGitHubLogin(body.to)) {
    invalid('`to` must be a GitHub login.')
  }
  if (typeof body.anonymous !== 'boolean') {
    invalid('`anonymous` must be true or false.')
  }
  if (body.customMessage !== undefined) {
    if (typeof body.customMessage !== 'string' || body.message !== undefined) {
      invalid('Send either `message` or `customMessage`.')
    }
    if (body.anonymous) {
      invalid('Anonymous ornaments use one of the preset messages.')
    }
    const customMessage = normaliseCustomMessage(body.customMessage)
    const problem = customMessageProblem(customMessage)
    if (problem) {
      invalid(problem)
    }
    return { to: body.to, message: CUSTOM_MESSAGE_FALLBACK, customMessage, anonymous: false }
  }
  if (typeof body.message !== 'string' || !isOrnamentMessageKey(body.message)) {
    invalid('`message` must be one of the preset messages.')
  }
  return { to: body.to, message: body.message, anonymous: body.anonymous }
}

/** Validates the body of `PATCH /api/account/gifts/:id`. */
export function parseAnonymousBody(body: unknown): boolean {
  if (!isRecord(body) || typeof body.anonymous !== 'boolean') {
    invalid('`anonymous` must be true or false.')
  }
  return body.anonymous
}

/** Validates the body of `PATCH /api/admin/messages/:id`. */
export function parseHiddenBody(body: unknown): boolean {
  if (!isRecord(body) || typeof body.hidden !== 'boolean') {
    invalid('`hidden` must be true or false.')
  }
  return body.hidden
}

/** Validates the body of `PUT /api/admin/bans/:accountId`. */
export function parseBannedBody(body: unknown): boolean {
  if (!isRecord(body) || typeof body.banned !== 'boolean') {
    invalid('`banned` must be true or false.')
  }
  return body.banned
}

/** Validates a GitHub account ID route parameter. */
export function parseAccountIdParam(id: string | undefined): number {
  if (!id || !/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id))) {
    throw createError({ status: 404, message: 'Account not found.' })
  }
  return Number(id)
}

/** Validates the body of `PUT /api/account/opt-out`. */
export function parseOptOutBody(body: unknown): boolean {
  if (!isRecord(body) || typeof body.optedOut !== 'boolean') {
    invalid('`optedOut` must be true or false.')
  }
  return body.optedOut
}

/** Validates the body of `POST /api/discover`. */
export function parseDiscoverBody(body: unknown): ParsedPackage[] {
  if (!isRecord(body) || !Array.isArray(body.packages)) {
    invalid('Send `packages`, a list of `{ ecosystem, name, direct }`.')
  }
  if (body.packages.length === 0 || body.packages.length > MAX_SCAN_PACKAGES) {
    invalid(`Scan between 1 and ${MAX_SCAN_PACKAGES} packages at a time.`)
  }
  const packages = new Map<string, ParsedPackage>()
  for (const item of body.packages as unknown[]) {
    const ecosystem = isRecord(item) ? item.ecosystem ?? 'npm' : undefined
    if (!isRecord(item) || !isEcosystem(ecosystem) || !isEcosystemPackageName(ecosystem, item.name) || typeof item.direct !== 'boolean') {
      invalid('Each package needs a known `ecosystem`, a valid `name` in it and a `direct` flag.')
    }
    const key = `${ecosystem}:${item.name}`
    packages.set(key, { ecosystem, name: item.name, direct: item.direct || packages.get(key)?.direct === true })
  }
  return [...packages.values()]
}

/** Validates the query of `GET /api/senders/:login`. */
export function parseSenderPresentsQuery(query: Record<string, unknown>): SenderPages {
  return { presents: parsePageCursor(query, 'presents-'), ornaments: parsePageCursor(query, 'ornaments-') }
}

/** Validates the `after` and `before` cursors of a paged list, each a gift ID, under an optional prefix. */
function parsePageCursor(query: Record<string, unknown>, prefix = ''): PageCursor {
  const cursor: PageCursor = {}
  for (const side of ['after', 'before'] as const) {
    const value = single(query[`${prefix}${side}`])
    if (value === undefined) continue
    if (!isGiftId(value)) {
      invalid(`\`${prefix}${side}\` is not a gift ID.`)
    }
    cursor[side] = value
  }
  return cursor
}

/** Validates a sender login route parameter. */
export function parseSenderLoginParam(login: string | undefined): string {
  if (!isGitHubLogin(login)) {
    throw createError({ status: 404, message: 'Sender not found.' })
  }
  return login
}

/** Validates a gift ID route parameter. */
export function parseGiftIdParam(id: string | undefined): string {
  if (!isGiftId(id)) {
    throw createError({ status: 404, message: 'Gift not found.' })
  }
  return id
}
