export const GITHUB_API_ORIGIN = 'https://api.github.com'

const PATH_SEGMENT = /^[\w.-]{1,100}$/
const REDIRECT_STATUSES = new Set([301, 302, 307, 308])
const MAX_REDIRECTS = 3

/** Calls are not started once GitHub reports fewer than this many remaining. */
export const DEFAULT_REST_RESERVE = 100
export const DEFAULT_GRAPHQL_RESERVE = 50
export const DEFAULT_SEARCH_RESERVE = 5

type GitHubResource = 'core' | 'graphql' | 'search'

export class GitHubError extends Error {
  constructor(readonly status: number) {
    super(`GitHub responded with ${status}.`)
    this.name = 'GitHubError'
  }
}

export class GitHubRateLimitError extends Error {
  constructor(readonly resetAt: string | null) {
    super('The GitHub rate limit for this account is nearly used up.')
    this.name = 'GitHubRateLimitError'
  }
}

export interface RateLimitState {
  remaining: number
  resetAt: string | null
}

export interface GraphQLError {
  type?: string
  message: string
  path?: (string | number)[]
}

export interface GraphQLResult<T> {
  data: T | null
  errors: GraphQLError[]
}

export interface RestOptions {
  query?: Record<string, string | number>
  /** Defaults to `application/vnd.github+json`. */
  accept?: string
  signal?: AbortSignal
}

export interface GraphQLOptions {
  signal?: AbortSignal
}

export interface GitHubClient {
  /** Requests `https://api.github.com/{segments}`. Every segment must be a plain path segment. */
  rest: (segments: string[], options?: RestOptions) => Promise<Response>
  /** Requests `https://api.github.com/search/{segments}`. Search has its own rate limit. */
  search: (segments: string[], options?: RestOptions) => Promise<Response>
  graphql: <T>(query: string, variables?: Record<string, unknown>, options?: GraphQLOptions) => Promise<GraphQLResult<T>>
  readonly limits: Readonly<Record<GitHubResource, RateLimitState | null>>
}

export interface GitHubClientOptions {
  fetch?: typeof globalThis.fetch
  /**
   * Resolves a token once GitHub refuses the one given, or `null` when the sign-in is over. Asked
   * at most once for a client, however many calls GitHub refuses.
   */
  renew?: (refusedToken: string) => Promise<string | null>
  restReserve?: number
  graphqlReserve?: number
  searchReserve?: number
}

export function isPathSegment(segment: string): boolean {
  return PATH_SEGMENT.test(segment) && segment !== '.' && segment !== '..'
}

function resetAt(headers: Headers): string | null {
  const reset = Number(headers.get('x-ratelimit-reset'))
  return Number.isFinite(reset) && reset > 0 ? new Date(reset * 1000).toISOString() : null
}

/** The one module that talks to the GitHub API, with the signed-in user's token. */
export function createGitHubClient(initialToken: string, options: GitHubClientOptions = {}): GitHubClient {
  const fetchImpl = options.fetch ?? globalThis.fetch
  const reserve = {
    core: options.restReserve ?? DEFAULT_REST_RESERVE,
    graphql: options.graphqlReserve ?? DEFAULT_GRAPHQL_RESERVE,
    search: options.searchReserve ?? DEFAULT_SEARCH_RESERVE,
  }
  const limits: Record<GitHubResource, RateLimitState | null> = { core: null, graphql: null, search: null }
  const firstRequests: Partial<Record<GitHubResource, Promise<unknown>>> = {}
  let token = initialToken
  let renewal: Promise<string | null> | undefined

  function assertBudget(resource: GitHubResource) {
    const limit = limits[resource]
    if (limit && limit.remaining < reserve[resource]) {
      throw new GitHubRateLimitError(limit.resetAt)
    }
  }

  function record(resource: GitHubResource, headers: Headers) {
    const remaining = headers.get('x-ratelimit-remaining')
    if (remaining !== null && Number.isFinite(Number(remaining))) {
      limits[resource] = { remaining: Number(remaining), resetAt: resetAt(headers) }
    }
  }

  async function send(url: URL, init: RequestInit, resource: GitHubResource): Promise<Response> {
    const first = firstRequests[resource]
    if (first) {
      await first.catch(() => {})
    }
    else {
      const request = sendNow(url, init, resource)
      firstRequests[resource] = request
      return await request
    }
    return await sendNow(url, init, resource)
  }

  /** The first call for each resource runs alone, so the remaining budget is known before calls run in parallel. */
  async function sendNow(url: URL, init: RequestInit, resource: GitHubResource): Promise<Response> {
    assertBudget(resource)
    const refused = token
    let response = await attempt(url, init)
    if (response.status === 401 && options.renew) {
      const next = await (renewal ??= options.renew(refused))
      if (next && next !== refused) {
        token = next
        response = await attempt(url, init)
      }
    }

    record(resource, response.headers)
    const exhausted = response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after')
    if (response.status === 429 || (response.status === 403 && exhausted)) {
      throw new GitHubRateLimitError(resetAt(response.headers))
    }
    if (response.status === 401) {
      throw new GitHubError(401)
    }
    return response
  }

  /** Asks for `url` with the token as it stands, following GitHub's redirects to its own origin. */
  async function attempt(url: URL, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers)
    headers.set('authorization', `Bearer ${token}`)
    headers.set('user-agent', 'merrychristmas.dev')
    headers.set('x-github-api-version', '2022-11-28')

    let target = url
    let response = await fetchImpl(target, { ...init, headers, redirect: 'manual' })
    for (let hops = 0; REDIRECT_STATUSES.has(response.status) && hops < MAX_REDIRECTS; hops++) {
      const location = response.headers.get('location')
      const next = location ? new URL(location, target) : null
      if (!next || next.origin !== GITHUB_API_ORIGIN) {
        throw new GitHubError(502)
      }
      target = next
      response = await fetchImpl(target, { ...init, headers, redirect: 'manual' })
    }
    if (REDIRECT_STATUSES.has(response.status)) {
      throw new GitHubError(502)
    }
    return response
  }

  function endpoint(segments: string[], prefix = ''): URL {
    if (segments.length === 0 || !segments.every(isPathSegment)) {
      throw new GitHubError(400)
    }
    return new URL(`/${prefix}${segments.map(encodeURIComponent).join('/')}`, GITHUB_API_ORIGIN)
  }

  function withQuery(url: URL, query: RestOptions['query']): URL {
    for (const [key, value] of Object.entries(query ?? {})) {
      url.searchParams.set(key, String(value))
    }
    return url
  }

  return {
    limits,
    async rest(segments, { query, accept, signal } = {}) {
      const url = withQuery(endpoint(segments), query)
      return await send(url, { headers: { accept: accept ?? 'application/vnd.github+json' }, signal }, 'core')
    },
    async search(segments, { query, accept, signal } = {}) {
      const url = withQuery(endpoint(segments, 'search/'), query)
      return await send(url, { headers: { accept: accept ?? 'application/vnd.github+json' }, signal }, 'search')
    },
    async graphql<T>(query: string, variables: Record<string, unknown> = {}, { signal }: GraphQLOptions = {}) {
      const response = await send(new URL('/graphql', GITHUB_API_ORIGIN), {
        method: 'POST',
        signal,
        headers: { 'accept': 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ query, variables }),
      }, 'graphql')
      if (!response.ok) {
        throw new GitHubError(response.status)
      }
      const body = await response.json() as { data?: T | null, errors?: GraphQLError[] }
      const errors = body.errors ?? []
      if (errors.some(error => error.type === 'RATE_LIMITED')) {
        throw new GitHubRateLimitError(limits.graphql?.resetAt ?? null)
      }
      return { data: body.data ?? null, errors }
    },
  }
}
