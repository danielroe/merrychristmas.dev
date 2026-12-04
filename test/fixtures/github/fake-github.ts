/**
 * An in-memory GitHub, npm registry, ecosyste.ms and AI Gateway decisions endpoint that respond in
 * the shapes their documentation gives, used as `fetch` in unit tests and patched over
 * `globalThis.fetch` in the browser test server.
 */
import { readFileSync, writeFileSync } from 'node:fs'

export interface FakeAccount {
  id: number
  login: string
  type: 'User' | 'Organization' | 'Bot'
  hasSponsorsListing?: boolean
  sponsorsCount?: number
  /** The activity `GET /users/{login}/events` shows, shaped to get this label from `@unveil/identity`. */
  activity?: 'organic' | 'mixed' | 'automation' | 'insufficient-data' | 'error'
  /** The profile's X username, as GitHub's `twitterUsername` gives it. */
  twitterUsername?: string | null
  /** The profile's social accounts. GitHub lists them for users only. */
  socialAccounts?: { provider: string, url: string }[]
  /** When `GET /user` says the account was created, in place of the date its activity implies. */
  createdAt?: string
}

export interface FakeSponsorship {
  id: string
  createdAt: string
  isOneTimePayment?: boolean
  privacyLevel?: 'PUBLIC' | 'PRIVATE'
  /** Past sponsorships are only listed with `activeOnly: false`. */
  isActive?: boolean
  /** Left out of `sponsorshipsAsSponsor`, as a new sponsorship is for some minutes after it is created. */
  unlisted?: boolean
  /** Returned by the single lookup even when the viewer asks for active ones only, as GitHub does for an ended one it has not settled yet. */
  returnInactive?: boolean
  /** The recipient's login. One missing from `accounts` is a deleted account. */
  to: string
  /** The type the recipient's node reports, when it is not the type of the account it names. */
  sponsorableType?: 'User' | 'Organization' | 'Bot'
  /** The tier's price, $5 a month when unset. Null when GitHub reports no readable tier. */
  tier?: { monthlyPriceInCents: number } | null
}

interface FakeContributor {
  login: string
  /** Commits per week, newest week last. */
  weeklyCommits: number[]
}

export interface FakeRepo {
  owner: string
  name: string
  /** `nameWithOwner` when the repository was renamed. */
  canonical?: string
  isPrivate?: boolean
  /** How many `202` responses `stats/contributors` gives before the statistics. */
  pendingResponses?: number
  /** Responds with `204`, as GitHub does for an empty repository. */
  empty?: boolean
  /** Milliseconds `stats/contributors` takes to respond, as it can for a large repository. */
  delayMs?: number
  contributors?: FakeContributor[]
  /** Files by path, such as `package.json` or `.github/FUNDING.yml`. */
  files?: Record<string, string>
  pushedAt?: string
  /** Logins that can see the repository through a collaboration or an organisation, beyond its owner. */
  access?: string[]
  /** Failures GitHub gives only to these logins, as a permission problem or an outage would. */
  failFor?: Record<string, {
    /** The repository's name and privacy in GraphQL. */
    name?: 'FORBIDDEN' | 'NULL'
    /** Any `FUNDING.yml` read from this repository through the contents API. */
    funding?: number | 'throw'
    stats?: number | 'throw'
  }>
}

export interface FakeWorld {
  /** Seconds since the epoch the fake clock reads, which stats weeks are counted back from. */
  now: number
  accounts: FakeAccount[]
  /** OAuth code to login. The access token for a code is `gho_<code>`. */
  codes: Record<string, string>
  /** Codes whose token exchange or profile fetch responds with a 502. */
  brokenCodes?: Record<string, 'token' | 'profile'>
  sponsorships: Record<string, FakeSponsorship[]>
  repos: FakeRepo[]
  /** npm package name to its `repository` field. */
  packages: Record<string, unknown>
  /** `ecosystem:name`, such as `pypi:requests`, to the `codeRepository` ecosyste.ms gives, or null for none. */
  ecosystemPackages?: Record<string, string | null>
  /**
   * What the npm registry or ecosyste.ms responds with for a package, by `ecosystem:name` such as
   * `npm:four-lib`, in place of the package. `hang` responds only by failing once the request is aborted.
   */
  registryFailures?: Record<string, { status: number, headers?: Record<string, string> } | 'hang'>
  /** Remaining REST and GraphQL calls per login. Defaults to 5000. */
  rateLimitRemaining?: Record<string, number>
  /** The OAuth scopes each login's token was granted. Defaults to `read:user`, all the site asks for. */
  scopes?: Record<string, string[]>
  /** Answers `user(login)` and `organization(login)` for an account of the other type, rather than `NOT_FOUND`. */
  looseTypes?: boolean
  /** Errors to add to every single-sponsorship lookup, with the paths the test gives. */
  lookupErrors?: { type?: string, path?: (string | number)[], message: string }[]
  /** Whether the viewer query alone fails, as GitHub's does when it cannot answer it. */
  viewerFails?: boolean
  /** Whether GitHub issues a refresh token with each sign-in, as it does for an app whose tokens expire. */
  refreshTokens?: boolean
  /** Seconds a token lasts, when GitHub says how long that is. Defaults to eight hours for an app that issues refresh tokens. */
  tokenExpirySeconds?: number
  /**
   * Seconds a token a refresh issues lasts, when that differs from the sign-in's, so a test can
   * hold a session whose token is nearly spent without waiting for one to age.
   */
  refreshedTokenExpirySeconds?: number
  /** Milliseconds the token endpoint takes to answer a refresh, so a test can hold two callers on it. */
  refreshDelayMs?: number
  /** The access tokens GitHub has stopped accepting, as it does once one expires or is revoked. */
  expiredTokens?: string[]
  /** The OAuth codes whose refresh token GitHub has stopped accepting. */
  deadRefresh?: string[]
  /** A status the token endpoint answers a refresh with, as a rate limit or an outage would. */
  refreshStatus?: number
  /** How the fake decision model answers. */
  decisions?: {
    /** Words that make a message unkind. Defaults to `useless` and `hate`. */
    unkind?: string[]
    /** A status the endpoint responds with for every request. */
    status?: number
  }
}

/** The AI Gateway key the fake decisions endpoint accepts. */
export const FAKE_GATEWAY_KEY = 'test-gateway-key'

/**
 * GraphQL fields that need an OAuth scope, as GitHub enforces them: the field, or the first of the
 * fields the query asks inside it, a pattern that finds the field in a query, and the scopes any
 * one of which grants it. A scope also grants its narrower ones.
 */
const SCOPED_FIELDS: { field: string | ((query: string) => string), pattern: RegExp, scopes: string[] }[] = [
  { field: 'platform', pattern: /\bfundingLinks\s*\{[^}]*\bplatform\b/, scopes: ['public_repo'] },
  { field: 'url', pattern: /\bfundingLinks\s*\{[^}]*\burl\b/, scopes: ['public_repo'] },
  { field: 'sponsorshipsAsSponsor', pattern: /\bviewer\b[\s\S]*\bsponsorshipsAsSponsor\b/, scopes: ['read:user'] },
  // GitHub reads an organisation in user search results only with `read:org`, even its login.
  { field: 'login', pattern: /\bsearch\s*\([^)]*type:\s*USER[\s\S]*\.\.\.\s*on\s+Organization\b/, scopes: ['read:org'] },
  {
    field: query => firstSelected(query, ['id', 'createdAt', 'isActive', 'isOneTimePayment', 'privacyLevel']) ?? 'sponsorshipForViewerAsSponsor',
    pattern: /\bsponsorshipForViewerAsSponsor\b/,
    scopes: ['read:user'],
  },
]

/** The first of `fields` the query selects, in the order given, or null when it selects none. */
function firstSelected(query: string, fields: string[]): string | null {
  return fields.find(field => new RegExp(`(?:^|[\\s{(])${field}(?=[\\s}])`).test(query)) ?? null
}
const SCOPE_IMPLIES: Record<string, string[]> = {
  repo: ['public_repo', 'repo:status', 'repo_deployment', 'repo:invite', 'security_events'],
  user: ['read:user', 'user:email', 'user:follow'],
}

function grants(granted: string[], scope: string): boolean {
  return granted.includes(scope) || granted.some(g => SCOPE_IMPLIES[g]?.includes(scope))
}

/** GitHub's response to a query with a field the token's scopes do not cover. */
function insufficientScopes(query: string, granted: string[]): { type: string, message: string, locations: { line: number, column: number }[] }[] {
  const violations = [
    ...SCOPED_FIELDS
      .filter(rule => rule.pattern.test(query))
      .map(rule => ({ field: typeof rule.field === 'function' ? rule.field(query) : rule.field, scopes: rule.scopes })),
    ...organisationRootFields(query),
  ]
  return violations
    .filter(rule => !rule.scopes.some(scope => grants(granted, scope)))
    .map((rule) => {
      const before = query.slice(0, query.search(new RegExp(`\\b${rule.field}\\b`)))
      const lines = before.split('\n')
      return {
        type: 'INSUFFICIENT_SCOPES',
        locations: [{ line: lines.length, column: lines.at(-1)!.length + 1 }],
        message: `Your token has not been granted the required scopes to execute this query. The '${rule.field}' field requires one of the following scopes: [${rule.scopes.map(s => `'${s}'`).join(', ')}], but your token has only been granted the: [${granted.length > 0 ? granted.map(s => `'${s}'`).join(', ') : `''`}] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.`,
      }
    })
}

/**
 * The root fields of `organization(login:)` that read the organisation itself, which need `read:org`.
 * `__typename` and the sponsorship inside it do not, so the sponsorship can be read with `read:user`.
 */
function organisationRootFields(query: string): { field: string, scopes: string[] }[] {
  const opening = /\borganization\s*\([^)]*\)\s*\{/.exec(query)
  if (!opening) {
    return []
  }
  const selections = query.slice(opening.index + opening[0].length)
  let root = ''
  let depth = 0
  for (const character of selections) {
    if (character === '{') {
      depth++
    }
    else if (character === '}') {
      if (depth === 0) {
        break
      }
      depth--
    }
    else if (depth === 0) {
      root += character
    }
  }
  const field = /(?:^|\s)(id|databaseId|login|avatarUrl)(?=\s|$)/.exec(root)?.[1]
  return field ? [{ field, scopes: ['read:org'] }] : []
}

export interface FakeRequest {
  method: string
  url: string
  authorization: string | null
  /** The query of a GraphQL request. */
  query?: string
}

interface FakeDecisionRequest {
  model: string
  input: unknown
  questions: { type: string, name?: string, instructions: string }[]
}

interface FakeFetchOptions {
  onRequest?: (request: FakeRequest) => void
}

const WEEK = 7 * 24 * 60 * 60

const ECOSYSTEM_REGISTRIES: Record<string, string> = {
  'pypi.org': 'pypi',
  'crates.io': 'cargo',
  'rubygems.org': 'gem',
  'proxy.golang.org': 'golang',
  'packagist.org': 'composer',
}

function json(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { 'content-type': 'application/json; charset=utf-8', ...init.headers },
  })
}

function avatarUrl(id: number) {
  return `https://avatars.githubusercontent.com/u/${id}?v=4`
}

function nodeIdFor(account: FakeAccount): string {
  return `${account.type === 'Organization' ? 'O' : 'U'}_fake${account.id}`
}

const DAY = 24 * 60 * 60 * 1000

function isoAt(ms: number) {
  return new Date(ms).toISOString()
}

function activityEvent(type: string, at: number, repo: string, login: string) {
  return { type, created_at: isoAt(at), repo: { name: repo }, actor: { login, type: 'User' }, payload: { action: 'opened' } }
}

/** Events and account age that `@unveil/identity` 3.3 classifies as the account's `activity`. */
function activityFor(account: FakeAccount, nowSeconds: number) {
  const now = nowSeconds * 1000
  const steady = Array.from({ length: 60 }, (_, i) => activityEvent(
    ['PushEvent', 'IssueCommentEvent', 'PullRequestEvent', 'PullRequestReviewEvent'][i % 4]!,
    now - i * DAY - (9 + (i % 8)) * 60 * 60 * 1000,
    `${account.login}/repo${i % 3}`,
    account.login,
  ))
  const forks = (count: number, gapMinutes: number) => Array.from({ length: count }, (_, i) => activityEvent('ForkEvent', now - i * gapMinutes * 60 * 1000, `someone/repo${i}`, account.login))
  switch (account.activity) {
    case 'automation':
      return { createdAt: now - 5 * DAY, events: [...forks(40, 20), ...steady.slice(0, 20)] }
    case 'mixed':
      return { createdAt: now - 60 * DAY, events: [...forks(6, 60), ...steady.slice(0, 40)] }
    case 'insufficient-data':
      return { createdAt: now - 3000 * DAY, events: steady.slice(0, 3) }
    default:
      return { createdAt: now - 3000 * DAY, events: steady }
  }
}

function restAccount(account: FakeAccount, nowSeconds = 0) {
  return {
    created_at: account.createdAt ?? isoAt(activityFor(account, nowSeconds).createdAt),
    public_repos: 30,
    followers: 50,
    following: 10,
    login: account.login,
    id: account.id,
    node_id: nodeIdFor(account),
    avatar_url: avatarUrl(account.id),
    gravatar_id: '',
    url: `https://api.github.com/users/${account.login}`,
    html_url: `https://github.com/${account.login}`,
    type: account.type,
    user_view_type: 'public',
    site_admin: false,
  }
}

function graphqlAccount(account: FakeAccount) {
  return {
    __typename: account.type === 'Organization' ? 'Organization' : 'User',
    databaseId: account.id,
    login: account.login,
    avatarUrl: avatarUrl(account.id),
  }
}

/** The OAuth code a token was issued for. Each refresh issues a token of its own, named after its grant. */
function codeOfToken(token: string): string | null {
  return token.startsWith('gho_') ? token.slice(4).replace(/_refresh(?:_\d+)?$/, '') : null
}

function newRefreshToken(code: string): string {
  return `refresh_${code}_${crypto.randomUUID()}`
}

/** The access token for a code's nth grant, so a refresh names a token its predecessor cannot be mistaken for. */
function accessTokenFor(code: string, grant: number): string {
  return grant === 0 ? `gho_${code}` : grant === 1 ? `gho_${code}_refresh` : `gho_${code}_refresh_${grant}`
}

/**
 * The OAuth grants GitHub keeps: which access token is good for each code, how many grants a code
 * has had, the tokens a refresh replaced, and the refresh tokens already traded. GitHub accepts
 * each refresh token once and stops accepting the access token it replaces.
 */
interface FakeOAuthState {
  current: Record<string, string>
  grants: Record<string, number>
  revoked: string[]
  traded: string[]
}

/** With `FAKE_GITHUB_STATE` set, the state is a file, so two server processes share one fake. */
const STATE_PATH = process.env.FAKE_GITHUB_STATE

const emptyState = (): FakeOAuthState => ({ current: {}, grants: {}, revoked: [], traded: [] })

/** The OAuth state of each world, so two worlds in one process never share a token. */
const states = new WeakMap<FakeWorld, FakeOAuthState>()

function readState(world: FakeWorld): FakeOAuthState {
  if (STATE_PATH) {
    try {
      return JSON.parse(readFileSync(STATE_PATH, 'utf8')) as FakeOAuthState
    }
    catch {
      return emptyState()
    }
  }
  let state = states.get(world)
  if (!state) {
    state = emptyState()
    states.set(world, state)
  }
  return state
}

function writeState(world: FakeWorld, state: FakeOAuthState) {
  if (STATE_PATH) {
    writeFileSync(STATE_PATH, JSON.stringify(state))
  }
  else {
    states.set(world, state)
  }
}

export function createFakeFetch(world: FakeWorld, options: FakeFetchOptions = {}): typeof globalThis.fetch {
  const pendingSeen = new Map<string, number>()
  const byLogin = (login: string) => world.accounts.find(a => a.login.toLowerCase() === login.toLowerCase())
  const findRepo = (owner: string, name: string) => world.repos.find(r =>
    `${r.owner}/${r.name}`.toLowerCase() === `${owner}/${name}`.toLowerCase()
    || r.canonical?.toLowerCase() === `${owner}/${name}`.toLowerCase())

  function loginForToken(authorization: string | null): string | null {
    const token = authorization?.replace(/^(?:Bearer|token) /, '')
    const code = token ? codeOfToken(token) : null
    if (!code || world.expiredTokens?.includes(token!) || readState(world).revoked.includes(token!)) {
      return null
    }
    return world.codes[code] ?? null
  }

  const scopesOf = (login: string) => world.scopes?.[login] ?? ['read:user']

  /** Kind unless the message holds an unkind word, whatever the questions' wording. */
  function decide(body: FakeDecisionRequest) {
    const text = JSON.stringify(body.input).toLowerCase()
    const unkind = (world.decisions?.unkind ?? ['useless', 'hate']).some(word => text.includes(word))
    return {
      model: body.model,
      answers: body.questions.map(question => ({
        type: 'predicate',
        name: question.name ?? null,
        probability: (question.name === 'kind') === unkind ? 0.03 : 0.97,
      })),
      usage: { input_tokens: 120, output_tokens: 0, total_tokens: 120 },
    }
  }

  function rateHeaders(login: string, resource: string) {
    const remaining = world.rateLimitRemaining?.[login] ?? 5000
    return {
      'x-oauth-scopes': scopesOf(login).join(', '),
      'x-ratelimit-limit': '5000',
      'x-ratelimit-remaining': String(remaining),
      'x-ratelimit-reset': String(world.now + 3600),
      'x-ratelimit-resource': resource,
    }
  }

  function tierOf(s: FakeSponsorship) {
    return { tier: s.tier === null ? null : { monthlyPriceInCents: s.tier?.monthlyPriceInCents ?? 500, isOneTime: s.isOneTimePayment ?? false } }
  }

  function sponsorableOf(s: FakeSponsorship) {
    const account = byLogin(s.to)
    if (!account) {
      return null
    }
    const node = graphqlAccount(account)
    return s.sponsorableType ? { ...node, __typename: s.sponsorableType } : node
  }

  function sponsorshipNode(s: FakeSponsorship, withTier: boolean) {
    return {
      id: s.id,
      createdAt: s.createdAt,
      isActive: s.isActive !== false,
      isOneTimePayment: s.isOneTimePayment ?? false,
      privacyLevel: s.privacyLevel ?? 'PUBLIC',
      ...(withTier ? tierOf(s) : {}),
      sponsorable: sponsorableOf(s),
    }
  }

  function stats(repo: FakeRepo) {
    const weeks = 60
    return (repo.contributors ?? []).map((contributor) => {
      const account = byLogin(contributor.login)!
      const commits = [...Array.from({ length: weeks - contributor.weeklyCommits.length }, () => 0), ...contributor.weeklyCommits]
      return {
        total: commits.reduce((a, b) => a + b, 0),
        weeks: commits.map((c, i) => ({ w: world.now - (weeks - 1 - i) * WEEK, a: c * 3, d: c, c })),
        author: restAccount(account),
      }
    })
  }

  function graphql(login: string, body: { query: string, variables?: Record<string, unknown> }): Response {
    const headers = rateHeaders(login, 'graphql')
    const { query, variables = {} } = body
    const scopeErrors = insufficientScopes(query, scopesOf(login))
    if (scopeErrors.length > 0) {
      return json({ data: null, errors: scopeErrors }, { headers })
    }
    if (query.includes('sponsorshipsAsSponsor')) {
      const viewer = byLogin(login)!
      const withTier = /\btier\s*\{/.test(query)
      const activeOnly = !/activeOnly:\s*false/.test(query)
      const pageSize = Math.min(100, Number(/first:\s*(\d+)/.exec(query)?.[1] ?? 100))
      const offset = typeof variables.after === 'string' ? Number(variables.after) : 0
      const all = (world.sponsorships[login] ?? []).filter(s => !s.unlisted && (!activeOnly || s.isActive !== false))
      const hasNextPage = offset + pageSize < all.length
      const nodes = all.slice(offset, offset + pageSize).map(s => sponsorshipNode(s, withTier))
      return json({
        data: {
          viewer: {
            ...graphqlAccount(viewer),
            sponsorshipsAsSponsor: { pageInfo: { hasNextPage, endCursor: hasNextPage ? String(offset + pageSize) : null }, nodes },
          },
        },
      }, { headers })
    }
    if (query.includes('sponsorshipForViewerAsSponsor')) {
      const field = /\b(user|organization)\s*\(\s*login:/.exec(query)?.[1] as 'user' | 'organization' | undefined
      if (!field) {
        return json({ errors: [{ message: 'The test GitHub does not know this query.' }] }, { headers })
      }
      const viewer = graphqlAccount(byLogin(login)!)
      const requested = String(variables.login)
      const account = byLogin(requested)
      const expected = field === 'user' ? 'User' : 'Organization'
      if (!account || (account.type !== expected && !world.looseTypes)) {
        return json({
          data: { viewer, [field]: null },
          errors: [{ type: 'NOT_FOUND', path: [field], message: `Could not resolve to ${field === 'user' ? 'a User' : 'an Organization'} with the login of '${requested}'.` }],
        }, { headers })
      }
      const activeOnly = !/activeOnly:\s*false/.test(query)
      const s = (world.sponsorships[login] ?? []).find(s => s.to.toLowerCase() === account.login.toLowerCase())
      const inactive = !!s && activeOnly && s.isActive === false && !s.returnInactive
      const value = {
        __typename: graphqlAccount(account).__typename,
        sponsorshipForViewerAsSponsor: s && !inactive ? sponsorshipNode(s, /\btier\s*\{/.test(query)) : null,
      }
      return json({ data: { viewer, [field]: value }, ...(world.lookupErrors ? { errors: world.lookupErrors } : {}) }, { headers })
    }
    if (query.includes('repository(owner:')) {
      const data: Record<string, unknown> = {}
      const errors: unknown[] = []
      for (const key of Object.keys(variables).filter(k => k.startsWith('o'))) {
        const i = key.slice(1)
        const repo = findRepo(String(variables[`o${i}`]), String(variables[`n${i}`]))
        const failure = repo?.failFor?.[login]?.name
        if (failure) {
          data[`r${i}`] = null
          if (failure === 'FORBIDDEN') {
            errors.push({ type: 'FORBIDDEN', path: [`r${i}`], message: 'Resource not accessible by integration' })
          }
          continue
        }
        if (!repo || repo.isPrivate) {
          data[`r${i}`] = null
          errors.push({ type: 'NOT_FOUND', path: [`r${i}`], message: 'Could not resolve to a Repository.' })
          continue
        }
        data[`r${i}`] = {
          nameWithOwner: repo.canonical ?? `${repo.owner}/${repo.name}`,
          isPrivate: false,
        }
      }
      return json(errors.length > 0 ? { data, errors } : { data }, { headers })
    }
    if (query.includes('exact: repositoryOwner(')) {
      const sponsorable = (account: FakeAccount | undefined) => account && account.type !== 'Bot'
        ? { ...graphqlAccount(account), hasSponsorsListing: account.hasSponsorsListing ?? false, sponsors: { totalCount: account.sponsorsCount ?? 0 } }
        : null
      const exact = sponsorable(byLogin(String(variables.login ?? '')))
      const nodes = (variables.ids as string[]).map(id => sponsorable(world.accounts.find(a => nodeIdFor(a) === id)))
      const errors = exact ? [] : [{ type: 'NOT_FOUND', path: ['exact'], message: 'Could not resolve to a RepositoryOwner.' }]
      return json({ data: { exact, nodes }, ...(errors.length > 0 ? { errors } : {}) }, { headers })
    }
    if (query.includes('repositoryOwner(')) {
      const data: Record<string, unknown> = {}
      for (const key of Object.keys(variables).filter(k => k.startsWith('l'))) {
        const account = byLogin(String(variables[key]))
        data[`a${key.slice(1)}`] = account && account.type !== 'Bot'
          ? {
              ...graphqlAccount(account),
              hasSponsorsListing: account.hasSponsorsListing ?? false,
              sponsors: { totalCount: account.sponsorsCount ?? 0 },
              twitterUsername: account.twitterUsername ?? null,
              ...(account.type === 'User' ? { socialAccounts: { nodes: account.socialAccounts ?? [] } } : {}),
            }
          : null
      }
      return json({ data }, { headers })
    }
    if (query.includes('nodes(ids')) {
      const ids = variables.ids as string[]
      const nodes = ids.map((id) => {
        const account = world.accounts.find(a => nodeIdFor(a) === id)
        if (!account || account.type === 'Bot') {
          return null
        }
        return {
          databaseId: account.id,
          hasSponsorsListing: account.hasSponsorsListing ?? false,
          sponsors: { totalCount: account.sponsorsCount ?? 0 },
        }
      })
      return json({ data: { nodes } }, { headers })
    }
    if (/^query\s*\{\s*viewer\s*\{\s*databaseId\s+login\s+avatarUrl\s*\}\s*\}$/.test(query.trim())) {
      if (world.viewerFails) {
        return json({ data: null, errors: [{ message: 'Something went wrong while executing your query.' }] }, { headers })
      }
      return json({ data: { viewer: graphqlAccount(byLogin(login)!) } }, { headers })
    }
    return json({ errors: [{ message: 'The test GitHub does not know this query.' }] }, { headers })
  }

  async function rest(login: string, method: string, url: URL, accept: string | null, signal: AbortSignal): Promise<Response> {
    const headers = rateHeaders(login, 'core')
    const segments = url.pathname.split('/').filter(Boolean).map(decodeURIComponent)
    const notFound = () => json({ message: 'Not Found', status: '404' }, { status: 404, headers })

    if (method === 'GET' && segments.length === 1 && segments[0] === 'user') {
      return json(restAccount(byLogin(login)!), { headers })
    }
    if (method === 'GET' && segments[0] === 'user' && segments[1] === 'repos') {
      const all = world.repos
        .filter(r => !r.isPrivate && (r.owner.toLowerCase() === login.toLowerCase() || r.access?.some(access => access.toLowerCase() === login.toLowerCase())))
        .map(r => ({ name: r.name, full_name: `${r.owner}/${r.name}`, owner: { login: r.owner }, private: false, pushed_at: r.pushedAt ?? null }))
      const perPage = Math.min(100, Math.max(1, Number(url.searchParams.get('per_page')) || 30))
      const page = Math.max(1, Number(url.searchParams.get('page')) || 1)
      const items = all.slice((page - 1) * perPage, page * perPage)
      if (page * perPage >= all.length) {
        return json(items, { headers })
      }
      const next = new URL(url)
      next.searchParams.set('page', String(page + 1))
      return json(items, { headers: { ...headers, link: `<${next.href}>; rel="next"` } })
    }
    if (method === 'GET' && segments[0] === 'search' && segments[1] === 'repositories') {
      const raw = url.searchParams.get('q') ?? ''
      const repoQualifier = /(?:^|\s)repo:(\S+)/.exec(raw)?.[1]?.toLowerCase()
      const term = raw
        .replace(/(?:^|\s)repo:\S+/g, '')
        .replace(/(?:^|\s)is:public\b/g, '')
        .replace(/(?:^|\s)in:name\b/g, '')
        .trim()
        .toLowerCase()
      const items = world.repos
        .filter(r => !r.isPrivate)
        .filter((r) => {
          const fullName = `${r.owner}/${r.name}`.toLowerCase()
          if (repoQualifier) return fullName === repoQualifier || r.canonical?.toLowerCase() === repoQualifier
          return term === '' || fullName.includes(term) || r.name.toLowerCase().includes(term)
        })
        .slice(0, Math.min(100, Number(url.searchParams.get('per_page')) || 30))
        .map(r => ({ name: r.name, full_name: `${r.owner}/${r.name}`, owner: { login: r.owner }, private: false, pushed_at: r.pushedAt ?? null }))
      return json({ total_count: items.length, incomplete_results: false, items }, { headers: { ...headers, 'x-ratelimit-resource': 'search' } })
    }
    if (method === 'GET' && segments[0] === 'search' && segments[1] === 'users') {
      const term = (url.searchParams.get('q') ?? '').replace(/(?:^|\s)in:login\b/g, '').trim().toLowerCase()
      const items = world.accounts
        .filter(account => term !== '' && account.login.toLowerCase().includes(term))
        .sort((a, b) => Number(b.login.toLowerCase() === term) - Number(a.login.toLowerCase() === term))
        .slice(0, Math.min(100, Number(url.searchParams.get('per_page')) || 30))
        .map(account => restAccount(account))
      return json({ total_count: items.length, incomplete_results: false, items }, { headers: { ...headers, 'x-ratelimit-resource': 'search' } })
    }
    if (method === 'GET' && segments[0] === 'users' && segments.length === 2) {
      const account = byLogin(segments[1]!)
      return account ? json(restAccount(account, world.now), { headers }) : notFound()
    }
    if (method === 'GET' && segments[0] === 'users' && segments[2] === 'events' && segments.length === 3) {
      const account = byLogin(segments[1]!)
      if (!account) {
        return notFound()
      }
      if (account.activity === 'error') {
        return json({ message: 'Server Error' }, { status: 500, headers })
      }
      return json(activityFor(account, world.now).events, { headers })
    }
    if (method === 'GET' && segments[0] === 'repos' && segments.length >= 3) {
      const repo = findRepo(segments[1]!, segments[2]!)
      if (!repo || repo.isPrivate) {
        return notFound()
      }
      const rest = segments.slice(3)
      if (rest.length === 0) {
        return json({ name: repo.name, full_name: `${repo.owner}/${repo.name}`, private: false, owner: { login: repo.owner } }, { headers })
      }
      if (rest[0] === 'stats' && rest[1] === 'contributors') {
        if (repo.delayMs) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, repo.delayMs)
            signal.addEventListener('abort', () => {
              clearTimeout(timer)
              reject(signal.reason)
            }, { once: true })
          })
        }
        const failure = repo.failFor?.[login]?.stats
        if (failure === 'throw') {
          throw new TypeError('fetch failed')
        }
        if (failure) {
          return json({ message: 'Failure' }, { status: failure, headers })
        }
        const key = `${repo.owner}/${repo.name}`
        const seen = pendingSeen.get(key) ?? 0
        if (seen < (repo.pendingResponses ?? 0)) {
          pendingSeen.set(key, seen + 1)
          return json({}, { status: 202, headers })
        }
        if (repo.empty) {
          return new Response(null, { status: 204, headers })
        }
        return json(stats(repo), { headers })
      }
      if (rest[0] === 'contents') {
        const path = rest.slice(1).join('/')
        const failure = repo.name === '.github' || path.startsWith('.github') ? repo.failFor?.[login]?.funding : undefined
        if (failure === 'throw') {
          throw new TypeError('fetch failed')
        }
        if (failure) {
          return json({ message: 'Failure' }, { status: failure, headers })
        }
        const content = repo.files?.[path]
        if (content === undefined) {
          const prefix = path ? `${path}/` : ''
          const entries = new Map<string, { name: string, path: string, type: string, size: number }>()
          for (const [file, body] of Object.entries(repo.files ?? {}).filter(([file]) => file.startsWith(prefix))) {
            const [name, ...deeper] = file.slice(prefix.length).split('/')
            entries.set(name!, { name: name!, path: `${prefix}${name}`, type: deeper.length > 0 ? 'dir' : 'file', size: deeper.length > 0 ? 0 : body.length })
          }
          return entries.size > 0 ? json([...entries.values()], { headers }) : notFound()
        }
        if (accept === 'application/vnd.github.raw+json') {
          return new Response(content, { headers: { ...headers, 'content-type': 'application/vnd.github.raw+json; charset=utf-8' } })
        }
        return json({ name: rest.at(-1), path, encoding: 'base64', content: btoa(content), size: content.length }, { headers })
      }
    }
    return notFound()
  }

  /** Issues tokens for a code, revoking the access token a refresh replaces, as GitHub does. */
  function grant(code: string, restart = false): Response {
    const state = readState(world)
    const grantNumber = restart ? 0 : (state.grants[code] ?? 0)
    const accessToken = accessTokenFor(code, grantNumber)
    const expiresIn = (restart ? world.tokenExpirySeconds : world.refreshedTokenExpirySeconds ?? world.tokenExpirySeconds) ?? 28_800
    // A refresh replaces one access token with another and revokes the first. Signing in again does not.
    const replaced = restart ? undefined : state.current[code]
    state.revoked = state.revoked.filter(token => token !== accessToken && token !== replaced)
    if (replaced && replaced !== accessToken) {
      state.revoked = [...state.revoked, replaced].slice(-200)
    }
    state.current[code] = accessToken
    state.grants[code] = grantNumber + 1
    writeState(world, state)
    return json({
      access_token: accessToken,
      token_type: 'bearer',
      scope: scopesOf(world.codes[code]!).join(','),
      ...world.refreshTokens
        // GitHub sends the lifetime of both tokens whenever it issues a refresh token.
        ? { refresh_token: newRefreshToken(code), expires_in: expiresIn, refresh_token_expires_in: 15_552_000 }
        : world.tokenExpirySeconds ? { expires_in: expiresIn } : {},
    })
  }

  function registryFailure(key: string, signal: AbortSignal): Promise<Response> | null {
    const failure = world.registryFailures?.[key]
    if (!failure) {
      return null
    }
    if (failure === 'hang') {
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
    }
    return Promise.resolve(json({ error: 'failure' }, { status: failure.status, headers: failure.headers }))
  }

  return async function fakeFetch(input, init) {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const authorization = request.headers.get('authorization')
    const query = url.href === 'https://api.github.com/graphql' && request.method === 'POST'
      ? (JSON.parse(await request.clone().text()) as { query?: string }).query
      : undefined
    options.onRequest?.({ method: request.method, url: url.href, authorization, ...(query === undefined ? {} : { query }) })

    if (url.origin === 'https://github.com' && url.pathname === '/login/oauth/access_token' && request.method === 'POST') {
      const text = await request.text()
      const params = text.trim().startsWith('{') ? JSON.parse(text) as Record<string, string> : Object.fromEntries(new URLSearchParams(text))
      if (params.grant_type === 'refresh_token') {
        if (world.refreshStatus) {
          return json({ message: 'API rate limit exceeded for this app.' }, { status: world.refreshStatus })
        }
        const refreshToken = params.refresh_token ?? ''
        const code = refreshToken.replace(/^refresh_/, '').replace(/_[^_]+$/, '')
        const state = readState(world)
        if (!world.codes[code] || world.deadRefresh?.includes(code) || state.traded.includes(refreshToken)) {
          return json({ error: 'bad_refresh_token', error_description: 'The refresh token passed is incorrect or expired.' })
        }
        state.traded.push(refreshToken)
        writeState(world, state)
        if (world.refreshDelayMs) {
          await new Promise(resolve => setTimeout(resolve, world.refreshDelayMs))
        }
        return grant(code)
      }
      const code = params.code ?? ''
      if (world.brokenCodes?.[code] === 'token') {
        return new Response(`upstream failure body for ${code}`, { status: 502 })
      }
      if (!world.codes[code]) {
        return json({ error: 'bad_verification_code', error_description: 'The code passed is incorrect or expired.' })
      }
      return grant(code, true)
    }

    if (url.origin === 'https://registry.npmjs.org' && request.method === 'GET') {
      const match = /^\/(.+)\/latest$/.exec(url.pathname)
      const name = match ? decodeURIComponent(match[1]!) : ''
      const failure = registryFailure(`npm:${name}`, init?.signal ?? request.signal)
      if (failure) {
        return failure
      }
      if (!(name in world.packages)) {
        return json({ error: 'Not found' }, { status: 404 })
      }
      const repository = world.packages[name]
      return json({ name, version: '1.0.0', ...(repository === undefined || repository === null ? {} : { repository }) })
    }

    if (url.origin === 'https://packages.ecosyste.ms' && request.method === 'GET') {
      const match = /^\/api\/v1\/registries\/([^/]+)\/packages\/([^/]+)\/codemeta$/.exec(url.pathname)
      const ecosystem = match ? ECOSYSTEM_REGISTRIES[match[1]!] : undefined
      const key = ecosystem ? `${ecosystem}:${decodeURIComponent(match![2]!)}` : ''
      const failure = registryFailure(key, init?.signal ?? request.signal)
      if (failure) {
        return failure
      }
      if (!world.ecosystemPackages || !(key in world.ecosystemPackages)) {
        return json({ error: 'not found' }, { status: 404 })
      }
      const repository = world.ecosystemPackages[key]
      return json({ '@context': 'https://w3id.org/codemeta/3.0', '@type': 'SoftwareSourceCode', 'name': key.slice(key.indexOf(':') + 1), ...(repository ? { codeRepository: repository } : {}) })
    }

    if (url.origin === 'https://ai-gateway.vercel.sh' && url.pathname === '/v1/decisions' && request.method === 'POST') {
      if (authorization !== `Bearer ${FAKE_GATEWAY_KEY}`) {
        return json({ error: { message: 'Invalid API key.', type: 'authentication_error' } }, { status: 401 })
      }
      if (world.decisions?.status) {
        return json({ error: { message: 'Failure', type: 'internal_server_error' } }, { status: world.decisions.status })
      }
      return json(decide(await request.json() as FakeDecisionRequest))
    }

    if (url.origin === 'https://api.github.com') {
      const login = loginForToken(authorization)
      if (!login) {
        return json({ message: 'Bad credentials', status: '401' }, { status: 401 })
      }
      const code = codeOfToken(authorization!.replace(/^(?:Bearer|token) /, ''))!
      if (world.brokenCodes?.[code] === 'profile' && url.pathname === '/user') {
        return new Response(`upstream failure body for ${code}`, { status: 502 })
      }
      if ((world.rateLimitRemaining?.[login] ?? 5000) <= 0) {
        return json({ message: 'API rate limit exceeded' }, { status: 403, headers: rateHeaders(login, 'core') })
      }
      if (url.pathname === '/graphql' && request.method === 'POST') {
        return graphql(login, await request.json() as { query: string, variables?: Record<string, unknown> })
      }
      return rest(login, request.method, url, request.headers.get('accept'), request.signal)
    }

    throw new TypeError(`The test network refuses ${request.method} ${url.origin}.`)
  }
}
