import { and, eq, gt, inArray, sql } from 'drizzle-orm'
import type { ParsedPackage } from '../../../shared/utils/discovery/lockfile/types'
import { githubFundingLogin, rankDiscovery } from '../../../shared/utils/discovery/rank'
import type { RankingAdjustments } from '../../../shared/utils/discovery/rank'
import type { DiscoverEvent, FundingLink, NamedAccount, RepoStatus, ScannedRepo, SponsorProfile } from '../../../shared/utils/discovery/types'
import { IDENTITY_CHECK_LIMIT } from '../../../shared/utils/discovery/weights'
import { namedAccounts, ownerFunding, packageRepos, repoAliases, repoCache, sponsorProfiles } from '../../database/schema'
import { Channel, forEachConcurrent } from '../concurrency'
import type { Database } from '../database'
import { GitHubRateLimitError } from '../github'
import { byKey } from '../order'
import type { GitHubClient } from '../github'
import { withoutAgents } from './agents'
import { fetchContributors } from './contributors'
import type { CachedContributor } from './contributors'
import { fetchOwnerFunding, fetchRepoFunding } from './funding'
import type { FundingFileResult } from './funding'
import { ACCOUNT_BATCH_SIZE, PROFILE_BATCH_SIZE, REPOSITORY_BATCH_SIZE, fetchNamedAccounts, fetchRepositories, fetchSponsorProfiles } from './graphql'
import type { FetchedAccount } from './graphql'
import { checkIdentities } from './identity'
import { RegistryError } from './npm'
import { lookupPackageRepository } from './packages'
import { createRegistryFetch, sharedRegistryHosts } from './registry-limits'
import type { RegistryHosts } from './registry-limits'
import { repoKey } from './repository'
import type { GitHubRepoRef } from './repository'
import type { OptedOut } from './opt-outs'
import { withOptOuts } from './opt-outs'
import { mergeHidden, readSponsoredAccounts, SPONSORED_WAIT_MS, withoutHiddenAccounts } from './sponsored'
import type { HiddenAccounts } from './sponsored'

const DAY = 24 * 60 * 60 * 1000
const PACKAGE_CACHE_TTL = 7 * DAY
const REPO_CACHE_TTL = 14 * DAY
/** How long GitHub's own report that a repository or account is missing is shared. */
const MISSING_CACHE_TTL = DAY
const PROFILE_CACHE_TTL = DAY
const GITHUB_CONCURRENCY = 8
const NPM_CONCURRENCY = 16
const ECOSYSTEMS_CONCURRENCY = 8
/** How long one package's registry lookup may take, retry included, before it counts as failed. */
export const LOOKUP_TIMEOUT_MS = 10_000
/** After this many lookups to one registry time out, the scan sends that registry nothing more. */
const MAX_LOOKUP_TIMEOUTS = 3

interface DiscoverOptions {
  db: Database
  github: GitHubClient
  /** Used for the npm registry and ecosyste.ms. */
  fetch?: typeof globalThis.fetch
  /** Each registry host's rate-limit back-off. Defaults to the one this server instance shares. */
  registryHosts?: RegistryHosts
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  /** No request or retry starts after this time, in milliseconds on `clock`, and requests in flight are aborted. */
  deadline?: number
  /** The clock the deadline is read from. Defaults to `Date.now`. */
  clock?: () => number
  signal?: AbortSignal
  /**
   * Leaves out the accounts the signed-in user already sponsors. They are read before anything
   * about a person is sent, and everyone is shown when they cannot be read in `sponsoredWaitMs`.
   */
  hideSponsored?: boolean
  sponsoredWaitMs?: number
  /**
   * Reads the accounts that take no gifts, once per scan, before anything about a person is sent.
   * Every contributor, named account and ranked person among them carries `acceptsGifts: false`.
   * When they cannot be read, everyone does.
   */
  optedOut?: () => Promise<ReadonlySet<number>>
  /**
   * The scanning account. It is left out of its own scan, and nothing this scan reads about it is
   * written to the shared cache: its own sponsor count, read with its own token, can include its
   * private sponsors.
   */
  viewer?: { id: number, login: string }
  /** How long a contributor waits for a full batch of Sponsors listing lookups before a partial batch. */
  profileIdleMs?: number
  /** Whether this scan still holds its account's slot. Checked at most every `leaseCheckMs`. */
  isCurrent?: () => Promise<boolean>
  leaseCheckMs?: number
}

/** How long a contributor waits for a full batch of Sponsors listing lookups before a partial batch is sent. */
const PROFILE_IDLE_MS = 2000
/** The most partial batches of Sponsors listing lookups one scan sends, on top of its full batches. */
export const MAX_PARTIAL_PROFILE_BATCHES = 5

/** How often a running scan checks that a newer scan from its account has not replaced it. */
const LEASE_CHECK_MS = 3000

interface RepoGroup {
  key: string
  ref: GitHubRepoRef
  packages: string[]
  direct: boolean
  /**
   * Whether GitHub confirmed the repository's canonical name and that it is public. Nothing about
   * an unconfirmed repository is cached, though its contributors and funding are still shown.
   */
  confirmed: boolean
}

type CacheRow = typeof repoCache.$inferSelect

interface EventSink {
  push: (event: DiscoverEvent) => void
}

interface Recorded {
  repos: ScannedRepo[]
  profiles: Map<number, SponsorProfile>
  accounts: Map<string, NamedAccount>
}

class ScanBudgetError extends Error {
  constructor(readonly reason: 'time-limit' | 'replaced' = 'time-limit') {
    super(reason === 'replaced' ? 'A newer scan replaced this one.' : 'The scan is out of time.')
    this.name = 'ScanBudgetError'
  }
}

/** The scan's time budget: a check before each request, and a signal that aborts requests in flight. */
interface Budget {
  signal: AbortSignal
  /** Whether a new request may start. */
  open: () => boolean
  /** Why the budget closed. */
  reason: () => 'time-limit' | 'replaced'
  github: GitHubClient
  fetch: typeof globalThis.fetch
  dispose: () => void
}

function createBudget(options: DiscoverOptions): Budget {
  const clock = options.clock ?? Date.now
  const controller = new AbortController()
  let replaced = false
  const abort = () => controller.abort(new ScanBudgetError())
  const { isCurrent } = options
  const leaseCheckMs = options.leaseCheckMs ?? LEASE_CHECK_MS
  let leaseCheckedAt = clock()
  let leaseChecking = false
  function checkLease() {
    if (!isCurrent || leaseChecking || clock() - leaseCheckedAt < leaseCheckMs) {
      return
    }
    leaseChecking = true
    leaseCheckedAt = clock()
    isCurrent()
      .then((current) => {
        if (!current && !controller.signal.aborted) {
          replaced = true
          controller.abort(new ScanBudgetError('replaced'))
        }
      })
      .catch(() => {})
      .finally(() => {
        leaseChecking = false
      })
  }
  if (options.signal?.aborted) {
    abort()
  }
  options.signal?.addEventListener('abort', abort)
  let timer: ReturnType<typeof setTimeout> | undefined
  if (options.deadline !== undefined) {
    const remaining = options.deadline - clock()
    if (remaining <= 0) {
      abort()
    }
    else {
      timer = setTimeout(abort, remaining)
    }
  }
  const open = () => {
    checkLease()
    return !controller.signal.aborted && (options.deadline === undefined || clock() < options.deadline)
  }
  const guard = () => {
    if (!open()) {
      throw new ScanBudgetError()
    }
  }
  const fetchImpl = options.fetch ?? globalThis.fetch
  const { github } = options
  const withBudget = (signal: AbortSignal | undefined) => signal ? AbortSignal.any([controller.signal, signal]) : controller.signal
  return {
    signal: controller.signal,
    open,
    reason: () => replaced ? 'replaced' : 'time-limit',
    github: {
      get limits() {
        return github.limits
      },
      rest: (segments, restOptions = {}) => {
        guard()
        return github.rest(segments, { ...restOptions, signal: withBudget(restOptions.signal) })
      },
      search: (segments, searchOptions = {}) => {
        guard()
        return github.search(segments, { ...searchOptions, signal: withBudget(searchOptions.signal) })
      },
      graphql: (query, variables, graphqlOptions = {}) => {
        guard()
        return github.graphql(query, variables, { ...graphqlOptions, signal: withBudget(graphqlOptions.signal) })
      },
    },
    fetch: (input, init) => {
      guard()
      return fetchImpl(input, { ...init, signal: withBudget(init?.signal ?? undefined) })
    },
    dispose: () => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
    },
  }
}

function isBudgetError(error: unknown): boolean {
  return error instanceof ScanBudgetError || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))
}

/**
 * Finds the people and projects behind a list of packages, as a stream of events: each package's
 * repository, from the npm registry or ecosyste.ms, then each repository's canonical name and
 * active contributors, then its funding links, then which contributors and funded accounts have a
 * Sponsors listing, then the final ranking. A repository's contributors are shown whatever happens
 * to its funding lookup. Only results GitHub or the registries gave authoritatively are cached and
 * shared between users.
 */
export function discover(packages: ParsedPackage[], options: DiscoverOptions): AsyncIterable<DiscoverEvent> {
  const channel = new Channel<DiscoverEvent>()
  const recorded: Recorded = { repos: [], profiles: new Map(), accounts: new Map() }
  const budget = createBudget(options)
  /** Events wait here until the viewer's sponsorships are known, so a hidden account is never sent. */
  let held: DiscoverEvent[] | null = []
  let filter: (event: DiscoverEvent) => DiscoverEvent | null = event => event
  const sponsored = options.hideSponsored
    ? readSponsoredAccounts(budget.github, options.sponsoredWaitMs ?? SPONSORED_WAIT_MS)
    : Promise.resolve(null)
  const viewer: HiddenAccounts | null = options.viewer
    ? { ids: new Set([options.viewer.id]), logins: new Set([options.viewer.login.toLowerCase()]) }
    : null
  const optedOut: Promise<OptedOut> = options.optedOut
    ? options.optedOut().catch(() => 'all' as const)
    : Promise.resolve(new Set<number>())
  const ready = Promise.all([sponsored, optedOut]).then(([hidden, refusing]) => {
    const leftOut = mergeHidden(viewer, hidden)
    filter = (event) => {
      const shown = leftOut ? withoutHiddenAccounts(event, leftOut) : event
      return shown && withOptOuts(shown, refusing)
    }
    const events = held!
    held = null
    for (const event of events) {
      deliver(event)
    }
  })
  function deliver(unfiltered: DiscoverEvent) {
    const event = filter(unfiltered)
    if (!event) {
      return
    }
    if (event.type === 'repo') {
      recorded.repos.push(event.repo)
    }
    else if (event.type === 'funding') {
      const i = recorded.repos.findIndex(repo => repo.repo === event.repo)
      if (i !== -1) {
        recorded.repos[i] = { ...recorded.repos[i]!, funding: event.funding }
      }
    }
    else if (event.type === 'sponsors') {
      for (const profile of event.profiles) {
        recorded.profiles.set(profile.id, profile)
      }
    }
    else if (event.type === 'accounts') {
      for (const account of event.accounts) {
        recorded.accounts.set(account.login.toLowerCase(), account)
      }
    }
    channel.push(event)
  }
  const sink: EventSink = {
    push(event) {
      if (held) {
        held.push(event)
      }
      else {
        deliver(event)
      }
    },
  }
  void run(packages, options, budget, sink)
    .catch(() => sink.push({ type: 'stopped', reason: 'error', resetAt: null }))
    .then(() => ready)
    .then(() => finish(options, budget, recorded, sink))
    .catch(() => {})
    .finally(() => {
      budget.dispose()
      channel.push({ type: 'done' })
      channel.close()
    })
  return channel
}

/**
 * Ranks the results, after checking the highest ranked accounts for automation. The check is
 * skipped when it cannot run, so it never holds back or fails the scan.
 */
async function finish(options: DiscoverOptions, budget: Budget, recorded: Recorded, sink: EventSink) {
  const now = options.now?.() ?? new Date()
  const provisional = rankDiscovery(recorded.repos, recorded.profiles, recorded.accounts)
  let adjustments: RankingAdjustments | undefined
  try {
    const candidates = provisional.people
      .filter(person => person.listed && person.namedBy.length === 0)
      .slice(0, IDENTITY_CHECK_LIMIT)
      .map(person => person.login)
    adjustments = await checkIdentities(options.db, budget.github, candidates, { now, canContinue: budget.open })
  }
  catch {
    adjustments = undefined
  }
  sink.push({ type: 'ranked', ranking: adjustments ? rankDiscovery(recorded.repos, recorded.profiles, recorded.accounts, adjustments) : provisional })
}

async function run(packages: ParsedPackage[], options: DiscoverOptions, budget: Budget, channel: EventSink) {
  const { db } = options
  const github = budget.github
  const sleep = options.sleep ?? (ms => new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms)
    budget.signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  }))
  const now = options.now?.() ?? new Date()
  const cutoff = (ttl: number) => new Date(now.getTime() - ttl)

  let stopped = false
  function stop(reason: 'rate-limit' | 'time-limit' | 'replaced', resetAt: string | null = null) {
    if (!stopped) {
      stopped = true
      channel.push({ type: 'stopped', reason, resetAt })
    }
  }
  function canCall(): boolean {
    if (stopped) {
      return false
    }
    if (!budget.open()) {
      stop(budget.reason())
      return false
    }
    return true
  }
  /** Runs a step that calls GitHub: `interrupted` when the scan stopped during it, `failed` for any other error. */
  async function guarded(call: () => Promise<void>): Promise<'done' | 'interrupted' | 'failed'> {
    try {
      await call()
      return 'done'
    }
    catch (error) {
      if (error instanceof GitHubRateLimitError) {
        stop('rate-limit', error.resetAt)
        return 'interrupted'
      }
      if (isBudgetError(error)) {
        stop(budget.reason())
        return 'interrupted'
      }
      return 'failed'
    }
  }

  const packageKey = (pkg: Pick<ParsedPackage, 'ecosystem' | 'name'>) => `${pkg.ecosystem}:${pkg.name}`
  const merged = new Map<string, ParsedPackage>()
  for (const pkg of packages) {
    merged.set(packageKey(pkg), { ...pkg, direct: pkg.direct || merged.get(packageKey(pkg))?.direct === true })
  }
  const unique = [...merged.values()]
  const repoByPackage = new Map<string, string | null>()
  /** Repositories cached for longer than they are trusted, shown only when the package cannot be looked up. */
  const staleRepos = new Map<string, string>()
  if (unique.length > 0) {
    const cached = await db.select().from(packageRepos)
      .where(inArray(packageRepos.name, [...new Set(unique.map(pkg => pkg.name))]))
    for (const row of cached) {
      if (row.fetchedAt > cutoff(row.missing ? MISSING_CACHE_TTL : PACKAGE_CACHE_TTL)) {
        repoByPackage.set(packageKey(row), row.repo)
      }
      else if (row.repo) {
        staleRepos.set(packageKey(row), row.repo)
      }
    }
  }
  const clock = options.clock ?? Date.now
  const registryFetch = createRegistryFetch(budget.fetch, {
    hosts: options.registryHosts ?? sharedRegistryHosts,
    clock,
    sleep,
    canWait: ms => budget.open() && (options.deadline === undefined || clock() + ms < options.deadline),
  })
  const unresponsive = {
    npm: { timeouts: 0, controller: new AbortController() },
    ecosystems: { timeouts: 0, controller: new AbortController() },
  }
  const resolvedNow: (typeof packageRepos.$inferInsert & Pick<ParsedPackage, 'ecosystem'>)[] = []
  async function resolvePackage(pkg: ParsedPackage) {
    const breaker = unresponsive[pkg.ecosystem === 'npm' ? 'npm' : 'ecosystems']
    if (!canCall()) {
      return
    }
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(new RegistryError('The lookup timed out.')), LOOKUP_TIMEOUT_MS)
    const signal = AbortSignal.any([timeout.signal, breaker.controller.signal])
    try {
      const lookup = await lookupPackageRepository(pkg, (input, init) => {
        signal.throwIfAborted()
        return registryFetch(input, { ...init, signal })
      })
      const repo = lookup.kind === 'found' && lookup.repo ? `${lookup.repo.owner}/${lookup.repo.name}` : null
      repoByPackage.set(packageKey(pkg), repo)
      resolvedNow.push({ ecosystem: pkg.ecosystem, name: pkg.name, repo, missing: lookup.kind === 'missing', fetchedAt: now })
    }
    catch {
      if (!budget.open()) {
        stop(budget.reason())
      }
      else if (timeout.signal.aborted && ++breaker.timeouts >= MAX_LOOKUP_TIMEOUTS) {
        breaker.controller.abort(new RegistryError('The registry is not responding.'))
      }
    }
    finally {
      clearTimeout(timer)
    }
  }
  const pending = unique.filter(pkg => !repoByPackage.has(packageKey(pkg)))
  await Promise.all([
    forEachConcurrent(pending.filter(pkg => pkg.ecosystem === 'npm'), NPM_CONCURRENCY, resolvePackage),
    forEachConcurrent(pending.filter(pkg => pkg.ecosystem !== 'npm'), ECOSYSTEMS_CONCURRENCY, resolvePackage),
  ])
  if (resolvedNow.length > 0) {
    await db.insert(packageRepos).values(byKey(resolvedNow, packageKey))
      .onConflictDoUpdate({ target: [packageRepos.ecosystem, packageRepos.name], set: { repo: sql`excluded.repo`, missing: sql`excluded.missing`, fetchedAt: sql`excluded.fetched_at` } })
  }

  const declared = new Map<string, RepoGroup>()
  const unresolved: string[] = []
  const lookupFailed: string[] = []
  for (const pkg of unique) {
    const cacheKey = packageKey(pkg)
    const repo = repoByPackage.has(cacheKey) ? repoByPackage.get(cacheKey) ?? null : staleRepos.get(cacheKey)
    if (repo === undefined) {
      lookupFailed.push(pkg.name)
      continue
    }
    if (!repo) {
      unresolved.push(pkg.name)
      continue
    }
    const [owner, name] = repo.split('/') as [string, string]
    const key = repoKey({ owner, name })
    const group = declared.get(key) ?? { key, ref: { owner, name }, packages: [], direct: false, confirmed: false }
    if (!group.packages.includes(pkg.name)) {
      group.packages.push(pkg.name)
    }
    group.direct ||= pkg.direct
    declared.set(key, group)
  }

  const aliases = new Map<string, string | null>()
  if (declared.size > 0) {
    const fresh = await db.select().from(repoAliases)
      .where(and(inArray(repoAliases.declared, [...declared.keys()]), gt(repoAliases.fetchedAt, cutoff(REPO_CACHE_TTL))))
    for (const row of fresh) {
      if (row.canonical !== null || row.fetchedAt > cutoff(MISSING_CACHE_TTL)) {
        aliases.set(row.declared, row.canonical)
      }
    }
  }
  const rows = new Map<string, CacheRow>()
  const canonicalKeys = [...new Set([...aliases.values()].filter((key): key is string => !!key))]
  if (canonicalKeys.length > 0) {
    for (const row of await db.select().from(repoCache).where(inArray(repoCache.repo, canonicalKeys))) {
      rows.set(row.repo, row)
    }
  }

  /** Repositories this scan could not look up, shown with this status and never cached. */
  const unsettled = new Map<string, RepoStatus>()
  const needNames = [...declared.values()].filter(group => !aliases.has(group.key))
  for (let i = 0; i < needNames.length && canCall(); i += REPOSITORY_BATCH_SIZE) {
    const batch = needNames.slice(i, i + REPOSITORY_BATCH_SIZE)
    await guarded(async () => {
      const results = await fetchRepositories(github, batch.map(group => group.ref))
      for (const [j, group] of batch.entries()) {
        const result = results[j]!
        if (result.kind === 'found' && parseCanonical(result.canonicalName)) {
          const canonical = result.canonicalName.toLowerCase()
          aliases.set(group.key, canonical)
          await db.insert(repoAliases).values({ declared: group.key, canonical, fetchedAt: now })
            .onConflictDoUpdate({ target: repoAliases.declared, set: { canonical, fetchedAt: now } })
          const value = { repo: canonical, canonicalName: result.canonicalName }
          const [updated] = await db.insert(repoCache).values(value)
            .onConflictDoUpdate({ target: repoCache.repo, set: value })
            .returning()
          rows.set(canonical, updated!)
        }
        else if (result.kind === 'missing') {
          aliases.set(group.key, null)
          await db.insert(repoAliases).values({ declared: group.key, canonical: null, fetchedAt: now })
            .onConflictDoUpdate({ target: repoAliases.declared, set: { canonical: null, fetchedAt: now } })
        }
        else if (result.kind === 'private') {
          unsettled.set(group.key, 'not-found')
        }
      }
    })
  }

  const groups = new Map<string, RepoGroup>()
  const local: { group: RepoGroup, status: RepoStatus }[] = []
  for (const group of declared.values()) {
    const status = unsettled.get(group.key)
    if (status) {
      local.push({ group, status })
      continue
    }
    if (!aliases.has(group.key)) {
      const existing = groups.get(group.key)
      if (existing) {
        existing.packages.push(...group.packages.filter(name => !existing.packages.includes(name)))
        existing.direct ||= group.direct
      }
      else if (!stopped) {
        groups.set(group.key, { ...group, packages: [...group.packages] })
      }
      continue
    }
    const canonical = aliases.get(group.key)
    if (!canonical) {
      local.push({ group, status: 'not-found' })
      continue
    }
    const existing = groups.get(canonical)
    const merged = existing?.confirmed
      ? existing
      : { key: canonical, ref: parseCanonical(rows.get(canonical)?.canonicalName ?? '') ?? group.ref, packages: existing?.packages ?? [], direct: existing?.direct ?? false, confirmed: true }
    merged.packages.push(...group.packages.filter(name => !merged.packages.includes(name)))
    merged.direct ||= group.direct
    groups.set(canonical, merged)
  }

  channel.push({ type: 'resolved', repos: groups.size + local.length, unresolved, lookupFailed })
  for (const { group, status } of local) {
    channel.push({
      type: 'repo',
      repo: { repo: `${group.ref.owner}/${group.ref.name}`, packages: group.packages, direct: group.direct, status, funding: [], contributors: [], truncated: false },
    })
  }
  if (groups.size === 0) {
    return
  }

  async function lookupNamedAccounts(funding: Iterable<FundingLink[]>) {
    const namedLogins = new Map<string, string>()
    for (const links of funding) {
      for (const link of links) {
        const login = githubFundingLogin(link)
        if (login) {
          namedLogins.set(login.toLowerCase(), login)
        }
      }
    }
    if (namedLogins.size === 0) {
      return
    }
    const cached = await db.select().from(namedAccounts)
      .where(and(inArray(namedAccounts.login, [...namedLogins.keys()]), gt(namedAccounts.fetchedAt, cutoff(PROFILE_CACHE_TTL))))
    const found: FetchedAccount[] = cached.flatMap(row => row.accountId !== null && row.displayLogin && row.type && row.avatarUrl
      ? [{ id: row.accountId, login: row.displayLogin, type: row.type, avatarUrl: row.avatarUrl, profile: { id: row.accountId, hasSponsorsListing: false, sponsorsCount: null } }]
      : [])
    const profileRows = found.length > 0
      ? await db.select().from(sponsorProfiles).where(inArray(sponsorProfiles.accountId, found.map(a => a.id)))
      : []
    for (const account of found) {
      const row = profileRows.find(p => p.accountId === account.id)
      account.profile = { id: account.id, hasSponsorsListing: row?.hasSponsorsListing ?? false, sponsorsCount: row?.sponsorsCount ?? null }
    }
    const known = new Set(cached.map(row => row.login))
    const misses = [...namedLogins.keys()].filter(login => !known.has(login))
    for (let i = 0; i < misses.length && canCall(); i += ACCOUNT_BATCH_SIZE) {
      const batch = misses.slice(i, i + ACCOUNT_BATCH_SIZE)
      await guarded(async () => {
        const { accounts, notFound } = await fetchNamedAccounts(github, batch.map(login => namedLogins.get(login)!))
        const values = byKey([...new Map([
          ...notFound.map(login => ({ login: login.toLowerCase(), accountId: null, displayLogin: null, type: null, avatarUrl: null, fetchedAt: now })),
          ...accounts.map(a => ({ login: a.login.toLowerCase(), accountId: a.id, displayLogin: a.login, type: a.type, avatarUrl: a.avatarUrl, fetchedAt: now })),
        ].map(value => [value.login, value])).values()].filter(value => value.accountId !== options.viewer?.id), value => value.login)
        if (values.length > 0) {
          await db.insert(namedAccounts).values(values).onConflictDoUpdate({
            target: namedAccounts.login,
            set: { accountId: sql`excluded.account_id`, displayLogin: sql`excluded.display_login`, type: sql`excluded.type`, avatarUrl: sql`excluded.avatar_url`, fetchedAt: sql`excluded.fetched_at` },
          })
        }
        const shared = accounts.map(a => a.profile).filter(p => p.id !== options.viewer?.id)
        if (shared.length > 0) {
          await upsertProfiles(shared)
        }
        found.push(...accounts)
      })
    }
    if (found.length > 0) {
      channel.push({ type: 'accounts', accounts: found.map(({ id, login, type, avatarUrl }) => ({ id, login, type, avatarUrl })) })
      channel.push({ type: 'sponsors', profiles: found.map(a => a.profile) })
    }
  }

  async function upsertProfiles(profiles: SponsorProfile[]) {
    await db.insert(sponsorProfiles)
      .values(byKey(profiles, p => p.id).map(p => ({ accountId: p.id, hasSponsorsListing: p.hasSponsorsListing, sponsorsCount: p.sponsorsCount, fetchedAt: now })))
      .onConflictDoUpdate({
        target: sponsorProfiles.accountId,
        set: { hasSponsorsListing: sql`excluded.has_sponsors_listing`, sponsorsCount: sql`excluded.sponsors_count`, fetchedAt: sql`excluded.fetched_at` },
      })
  }

  const seenAccounts = new Set<number>()
  let pendingProfiles: CachedContributor[] = []
  let profileQueue = Promise.resolve()

  function lookupProfiles(contributors: CachedContributor[]): Promise<void> {
    profileQueue = profileQueue.then(() => flushProfiles(contributors))
    return profileQueue
  }

  async function flushProfiles(contributors: CachedContributor[]) {
    if (contributors.length === 0) {
      return
    }
    const ids = contributors.map(c => c.id)
    const cached = await db.select().from(sponsorProfiles)
      .where(and(inArray(sponsorProfiles.accountId, ids), gt(sponsorProfiles.fetchedAt, cutoff(PROFILE_CACHE_TTL))))
    const known = new Set(cached.map(row => row.accountId))
    if (cached.length > 0) {
      channel.push({
        type: 'sponsors',
        profiles: cached.map(row => ({ id: row.accountId, hasSponsorsListing: row.hasSponsorsListing, sponsorsCount: row.sponsorsCount })),
      })
    }
    const misses = contributors.filter(c => !known.has(c.id))
    for (let i = 0; i < misses.length && canCall(); i += PROFILE_BATCH_SIZE) {
      const batch = misses.slice(i, i + PROFILE_BATCH_SIZE)
      await guarded(async () => {
        const { profiles, notFound } = await fetchSponsorProfiles(github, batch.map(c => c.nodeId))
        const missing = new Set(notFound)
        const all = [
          ...profiles,
          ...batch.filter(c => missing.has(c.nodeId)).map(c => ({ id: c.id, hasSponsorsListing: false, sponsorsCount: null })),
        ]
        const shared = all.filter(p => p.id !== options.viewer?.id)
        if (shared.length > 0) {
          await upsertProfiles(shared)
        }
        if (all.length > 0) {
          channel.push({ type: 'sponsors', profiles: all })
        }
      })
    }
  }

  let idleTimer: ReturnType<typeof setTimeout> | undefined
  let partialBatches = 0
  budget.signal.addEventListener('abort', () => clearTimeout(idleTimer), { once: true })

  function flushPending(): Promise<void> {
    const batch = pendingProfiles
    pendingProfiles = []
    return lookupProfiles(batch)
  }

  /**
   * Looks up Sponsors listings in full batches, and sends a partial batch `options.profileIdleMs`
   * after the first contributor in it was queued, at most `MAX_PARTIAL_PROFILE_BATCHES` times a scan.
   */
  function queueProfiles(contributors: CachedContributor[]): Promise<void> | undefined {
    let added = false
    for (const contributor of contributors) {
      if (!seenAccounts.has(contributor.id)) {
        seenAccounts.add(contributor.id)
        pendingProfiles.push(contributor)
        added = true
      }
    }
    if (!added) {
      return
    }
    if (pendingProfiles.length >= PROFILE_BATCH_SIZE) {
      clearTimeout(idleTimer)
      idleTimer = undefined
      return flushPending()
    }
    if (idleTimer === undefined && partialBatches < MAX_PARTIAL_PROFILE_BATCHES) {
      idleTimer = setTimeout(() => {
        idleTimer = undefined
        if (stopped || pendingProfiles.length === 0) {
          return
        }
        partialBatches++
        flushPending().catch(() => {})
      }, options.profileIdleMs ?? PROFILE_IDLE_MS)
    }
  }

  const owners = [...new Set([...groups.values()].map(group => group.ref.owner.toLowerCase()))]
  /** Each owner's default funding links, or null when it has none, as cached or looked up in this scan. */
  const ownerLinks = new Map<string, FundingLink[] | null>()
  for (const row of await db.select().from(ownerFunding).where(and(inArray(ownerFunding.owner, owners), gt(ownerFunding.fetchedAt, cutoff(REPO_CACHE_TTL))))) {
    if (row.funding !== null || row.fetchedAt > cutoff(MISSING_CACHE_TTL)) {
      ownerLinks.set(row.owner, row.funding)
    }
  }
  /** Funding links already shown for each repository, by the name it was shown under. */
  const shownFunding = new Map<string, FundingLink[]>()
  /** Repositories whose funding is looked up once every contributor lookup has finished. */
  const fundingQueue: { group: RepoGroup, name: string, ownKnown: boolean }[] = []

  function hasFreshOwnFunding(group: RepoGroup, row: CacheRow | undefined): row is CacheRow {
    return group.confirmed && !!row?.fundingFetchedAt && row.fundingFetchedAt >= cutoff(row.funding === null ? MISSING_CACHE_TTL : REPO_CACHE_TTL)
  }

  function emitRepo(group: RepoGroup, row: CacheRow | undefined, read: RepoStatus, everyone: CachedContributor[], truncated: boolean) {
    const contributors = withoutAgents(everyone)
    const status = read === 'ok' && contributors.length === 0 ? 'empty' : read
    const name = row?.canonicalName ?? `${group.ref.owner}/${group.ref.name}`
    let funding: FundingLink[] = []
    if (status !== 'not-found') {
      const ownKnown = hasFreshOwnFunding(group, row)
      const own = ownKnown ? row.funding : null
      const owner = group.ref.owner.toLowerCase()
      if (own) {
        funding = own
      }
      else if (ownKnown && ownerLinks.has(owner)) {
        funding = ownerLinks.get(owner) ?? []
      }
      else {
        fundingQueue.push({ group, name, ownKnown })
      }
      shownFunding.set(name, funding)
    }
    const repo: ScannedRepo = {
      repo: name,
      packages: group.packages,
      direct: group.direct,
      status,
      funding,
      contributors: contributors.map(({ id, login, avatarUrl, commits, activeWeeks, commitShare }) => ({ id, login, avatarUrl, commits, activeWeeks, commitShare })),
      truncated,
    }
    channel.push({ type: 'repo', repo })
    return queueProfiles(contributors)
  }

  /** `ok` and `empty` are shared for the season, a reported `not-found` for a day, anything else never. */
  function isSettled(row: CacheRow | undefined): boolean {
    if (!row?.contributorsFetchedAt || !row.status) {
      return false
    }
    if (row.status === 'ok' || row.status === 'empty') {
      return row.contributorsFetchedAt >= cutoff(REPO_CACHE_TTL)
    }
    return row.status === 'not-found' && row.contributorsFetchedAt >= cutoff(MISSING_CACHE_TTL)
  }

  const ordered = [...groups.values()].sort((a, b) =>
    Number(isSettled(rows.get(b.key))) - Number(isSettled(rows.get(a.key)))
    || Number(b.direct) - Number(a.direct),
  )

  await forEachConcurrent(ordered, GITHUB_CONCURRENCY, async (group) => {
    const row = group.confirmed ? rows.get(group.key) : undefined
    if (row && isSettled(row)) {
      await emitRepo(group, row, row.status!, row.contributors ?? [], row.contributorsTruncated)
      return
    }
    if (!canCall()) {
      return
    }
    let result: Awaited<ReturnType<typeof fetchContributors>> = { status: 'error', contributors: [], truncated: false }
    const outcome = await guarded(async () => {
      const ref = row?.canonicalName ? parseCanonical(row.canonicalName) ?? group.ref : group.ref
      result = await fetchContributors(github, ref, { now, sleep, canRetry: canCall })
    })
    if (outcome === 'interrupted') {
      return
    }
    if (!group.confirmed) {
      await emitRepo(group, undefined, result.status, result.contributors, result.truncated)
      return
    }
    if (result.status === 'ok' || result.status === 'empty' || result.status === 'not-found') {
      const value = {
        repo: group.key,
        status: result.status,
        contributors: result.contributors,
        contributorsTruncated: result.truncated,
        contributorsFetchedAt: now,
      }
      const [updated] = await db.insert(repoCache).values(value)
        .onConflictDoUpdate({ target: repoCache.repo, set: value })
        .returning()
      await emitRepo(group, updated, result.status, result.contributors, result.truncated)
      return
    }
    if (row?.status === 'ok' && row.contributors) {
      await emitRepo(group, row, 'ok', row.contributors, row.contributorsTruncated)
      return
    }
    await emitRepo(group, row, result.status, [], false)
  })

  /** A funding file lookup, as `unknown` when it failed or the scan stopped during it. */
  async function readFundingFile(call: () => Promise<FundingFileResult>): Promise<FundingFileResult> {
    const box: { result: FundingFileResult } = { result: { kind: 'unknown' } }
    await guarded(async () => {
      box.result = await call()
    })
    return box.result
  }

  const ownerLookups = new Map<string, Promise<FundingLink[] | null | undefined>>()

  /** An owner's default funding links, null when it has none, or undefined when GitHub gave no answer. */
  function lookupOwnerFunding(login: string): Promise<FundingLink[] | null | undefined> {
    const owner = login.toLowerCase()
    if (ownerLinks.has(owner)) {
      return Promise.resolve(ownerLinks.get(owner)!)
    }
    let lookup = ownerLookups.get(owner)
    if (!lookup) {
      lookup = (async () => {
        if (!canCall()) {
          return undefined
        }
        const result = await readFundingFile(() => fetchOwnerFunding(github, login))
        if (result.kind === 'unknown') {
          return undefined
        }
        const funding = result.kind === 'found' ? result.funding : null
        ownerLinks.set(owner, funding)
        await db.insert(ownerFunding).values({ owner, funding, fetchedAt: now })
          .onConflictDoUpdate({ target: ownerFunding.owner, set: { funding, fetchedAt: now } })
        return funding
      })()
      ownerLookups.set(owner, lookup)
    }
    return lookup
  }

  await forEachConcurrent(fundingQueue, GITHUB_CONCURRENCY, async ({ group, name, ownKnown }) => {
    let own: FundingLink[] | null = null
    if (!ownKnown) {
      if (!canCall()) {
        return
      }
      const result = await readFundingFile(() => fetchRepoFunding(github, group.ref))
      if (result.kind === 'unknown') {
        return
      }
      own = result.kind === 'found' ? result.funding : null
      if (group.confirmed) {
        await db.update(repoCache).set({ funding: own, fundingFetchedAt: now }).where(eq(repoCache.repo, group.key))
      }
    }
    const funding = own ?? await lookupOwnerFunding(group.ref.owner)
    if (funding && funding.length > 0) {
      shownFunding.set(name, funding)
      channel.push({ type: 'funding', repo: name, funding })
    }
  })

  clearTimeout(idleTimer)
  await lookupNamedAccounts(shownFunding.values())
  await flushPending()
}

function parseCanonical(name: string): GitHubRepoRef | null {
  const [owner, repo] = name.split('/')
  return owner && repo ? { owner, name: repo } : null
}
