import { parseDocument } from 'yaml'
import type { FundingLink } from '../../../shared/utils/discovery/types'
import { isGitHubLogin } from '../../../shared/utils/account/validation'
import type { GitHubClient } from '../github'
import type { GitHubRepoRef } from './repository'

/** Larger funding files are not read. GitHub's own limit for the file is far below this. */
export const MAX_FUNDING_BYTES = 16 * 1024
/** GitHub shows at most this many sponsored accounts and custom links. */
const MAX_GITHUB_ACCOUNTS = 5
const MAX_CUSTOM_LINKS = 4

const NAME = /^[\w.-]{1,100}$/
const TIDELIFT = /^(?:npm|pypi|rubygems|maven|packagist|nuget)\/(?:@[\w.-]{1,100}\/)?[\w.-]{1,214}$/
const THANKS_DEV = /^[uo]\/(?:gh|gl)\/[\w.-]{1,100}$/

function path(value: string): string {
  return value.split('/').map(encodeURIComponent).join('/')
}

/** Each documented `FUNDING.yml` key, with the platform name GitHub uses and how its link is built. */
const PLATFORMS: Record<string, { platform: string, valid: RegExp, url: (value: string) => string }> = {
  community_bridge: { platform: 'COMMUNITY_BRIDGE', valid: NAME, url: v => `https://funding.communitybridge.org/projects/${path(v)}` },
  issuehunt: { platform: 'ISSUEHUNT', valid: NAME, url: v => `https://issuehunt.io/r/${path(v)}` },
  ko_fi: { platform: 'KO_FI', valid: NAME, url: v => `https://ko-fi.com/${path(v)}` },
  lfx_crowdfunding: { platform: 'LFX_CROWDFUNDING', valid: NAME, url: v => `https://crowdfunding.lfx.linuxfoundation.org/projects/${path(v)}` },
  liberapay: { platform: 'LIBERAPAY', valid: NAME, url: v => `https://liberapay.com/${path(v)}` },
  open_collective: { platform: 'OPEN_COLLECTIVE', valid: NAME, url: v => `https://opencollective.com/${path(v)}` },
  patreon: { platform: 'PATREON', valid: NAME, url: v => `https://patreon.com/${path(v)}` },
  polar: { platform: 'POLAR', valid: NAME, url: v => `https://polar.sh/${path(v)}` },
  buy_me_a_coffee: { platform: 'BUY_ME_A_COFFEE', valid: NAME, url: v => `https://buymeacoffee.com/${path(v)}` },
  thanks_dev: { platform: 'THANKS_DEV', valid: THANKS_DEV, url: v => `https://thanks.dev/${path(v)}` },
  tidelift: { platform: 'TIDELIFT', valid: TIDELIFT, url: v => `https://tidelift.com/funding/github/${path(v)}` },
}

function strings(value: unknown): string[] {
  const list = Array.isArray(value) ? value : [value]
  return list.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean)
}

function httpsUrl(value: string): string | null {
  if (value.length > 2048) {
    return null
  }
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  }
  catch {
    return null
  }
}

/**
 * The links a `FUNDING.yml` gives, in the order of its keys. Only the documented keys are read:
 * `github` takes logins, `custom` takes `https` URLs, and every other platform takes a name that
 * goes into that platform's fixed URL. Anything else, and any file that is not a plain mapping, gives
 * no links.
 */
export function parseFundingFile(text: string): FundingLink[] {
  if (text.length > MAX_FUNDING_BYTES) {
    return []
  }
  let parsed: unknown
  try {
    const document = parseDocument(text, { uniqueKeys: true, prettyErrors: false })
    if (document.errors.length > 0) {
      return []
    }
    parsed = document.toJS({ maxAliasCount: 0 })
  }
  catch {
    return []
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return []
  }
  const links: FundingLink[] = []
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (key === 'github') {
      for (const login of strings(value).filter(isGitHubLogin).slice(0, MAX_GITHUB_ACCOUNTS)) {
        links.push({ platform: 'GITHUB', url: `https://github.com/${login}` })
      }
    }
    else if (key === 'custom') {
      for (const url of strings(value).map(httpsUrl).filter((url): url is string => url !== null).slice(0, MAX_CUSTOM_LINKS)) {
        links.push({ platform: 'CUSTOM', url })
      }
    }
    else if (Object.hasOwn(PLATFORMS, key)) {
      const platform = PLATFORMS[key]!
      const [name] = strings(value)
      if (name && platform.valid.test(name)) {
        links.push({ platform: platform.platform, url: platform.url(name) })
      }
    }
  }
  const seen = new Set<string>()
  return links.filter(link => !seen.has(link.url) && !!seen.add(link.url))
}

/**
 * - `found`: the file exists, with the links it gives (perhaps none).
 * - `missing`: GitHub reports no such file, or no such repository.
 * - `unknown`: GitHub gave no authoritative answer, so nothing is cached.
 */
export type FundingFileResult = { kind: 'found', funding: FundingLink[] } | { kind: 'missing' | 'unknown' }

interface ContentEntry {
  name: string
  type: string
  size: number
}

type Listing = { kind: 'listed', entries: ContentEntry[] } | { kind: 'missing' | 'unknown' }

/** Lists one directory of a repository. A directory or repository that does not exist is `missing`. */
async function listDirectory(github: GitHubClient, path: string[]): Promise<Listing> {
  const response = await github.rest(path)
  if (response.status === 404) {
    return { kind: 'missing' }
  }
  if (!response.ok) {
    return { kind: 'unknown' }
  }
  const entries = await response.json() as unknown
  return Array.isArray(entries)
    ? { kind: 'listed', entries: entries.filter((entry): entry is ContentEntry => typeof entry?.name === 'string' && typeof entry.type === 'string') }
    : { kind: 'missing' }
}

/**
 * Reads the funding file from a directory listing. GitHub matches the name `funding.yml` in any
 * case, while the contents API matches paths exactly, so the name is taken from the listing.
 */
async function readFundingFile(github: GitHubClient, path: string[], entries: ContentEntry[]): Promise<FundingFileResult> {
  const file = entries.find(entry => entry.type === 'file' && entry.name.toLowerCase() === 'funding.yml')
  if (!file) {
    return { kind: 'missing' }
  }
  if (typeof file.size !== 'number' || file.size > MAX_FUNDING_BYTES) {
    return { kind: 'found', funding: [] }
  }
  const response = await github.rest([...path, file.name], { accept: 'application/vnd.github.raw+json' })
  if (response.status === 404) {
    return { kind: 'missing' }
  }
  if (!response.ok) {
    return { kind: 'unknown' }
  }
  return { kind: 'found', funding: parseFundingFile(await response.text()) }
}

/** The funding file in a repository's own `.github` directory. */
export async function fetchRepoFunding(github: GitHubClient, repo: GitHubRepoRef): Promise<FundingFileResult> {
  const path = ['repos', repo.owner, repo.name, 'contents', '.github']
  const listing = await listDirectory(github, path)
  return listing.kind === 'listed' ? await readFundingFile(github, path, listing.entries) : listing
}

/**
 * The default funding file an account keeps in its `.github` repository, at the root or in its
 * `.github` directory, which applies to its repositories that have none of their own.
 */
export async function fetchOwnerFunding(github: GitHubClient, owner: string): Promise<FundingFileResult> {
  const root = ['repos', owner, '.github', 'contents']
  const listing = await listDirectory(github, root)
  if (listing.kind !== 'listed') {
    return listing
  }
  const atRoot = await readFundingFile(github, root, listing.entries)
  if (atRoot.kind !== 'missing' || !listing.entries.some(entry => entry.type === 'dir' && entry.name === '.github')) {
    return atRoot
  }
  const nested = [...root, '.github']
  const inner = await listDirectory(github, nested)
  return inner.kind === 'listed' ? await readFundingFile(github, nested, inner.entries) : inner
}
