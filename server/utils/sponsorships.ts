import type { GiftParty } from '../../shared/types/gift'
import { lookupState } from './discovery/graphql'
import type { GitHubClient, GraphQLResult } from './github'
import { GitHubError } from './github'

/** Sponsorships created on or after this are new this Christmas. */
export const NEW_THIS_CHRISTMAS = new Date('2026-12-01T00:00:00Z')
const PAGE_SIZE = 100
const MAX_PAGES = 10
/** Node IDs are opaque and come in more than one format, so only their length is checked. */
const MAX_NODE_ID_LENGTH = 256
/** A larger monthly price is treated as unreadable. */
const MAX_PRICE_IN_CENTS = 100_000_000

export interface Account extends GiftParty {
  id: number
}

export interface ViewerSponsorship {
  /** The sponsorship's node ID. Never leaves the server. */
  nodeId: string
  createdAt: Date
  isOneTimePayment: boolean
  isPrivate: boolean
  to: Account
  /**
   * The tier's price in US cents, or null when GitHub reports no readable tier. Only read when
   * placing, and only ever added to the totals.
   */
  priceInCents?: number | null
}

/** An account that can be sponsored, named by its login and whether it is a user or an organisation. */
export interface Sponsorable {
  login: string
  type: GiftParty['type']
}

const SPONSORSHIP_FIELDS = (withPrice: boolean) => `id
        createdAt
        isActive
        isOneTimePayment
        privacyLevel${withPrice ? '\n        tier { monthlyPriceInCents isOneTime }' : ''}`

const query = (withPrice: boolean) => `query($after: String) {
  viewer {
    databaseId
    login
    avatarUrl
    sponsorshipsAsSponsor(first: ${PAGE_SIZE}, after: $after, activeOnly: true) {
      pageInfo { hasNextPage endCursor }
      nodes {
        ${SPONSORSHIP_FIELDS(withPrice)}
        sponsorable {
          __typename
          ... on User { databaseId login avatarUrl }
          ... on Organization { databaseId login avatarUrl }
        }
      }
    }
  }
}`

/** The GraphQL field that reads an account of each type. */
const OWNER_FIELD = { User: 'user', Organization: 'organization' } as const satisfies Record<Sponsorable['type'], string>

const lookupQuery = (field: typeof OWNER_FIELD[Sponsorable['type']], withPrice: boolean) => `query($login: String!) {
  viewer { databaseId login avatarUrl }
  ${field}(login: $login) {
    __typename
    sponsorshipForViewerAsSponsor(activeOnly: true) {
        ${SPONSORSHIP_FIELDS(withPrice)}
        sponsorable {
          __typename
          ... on User { databaseId login avatarUrl }
          ... on Organization { databaseId login avatarUrl }
        }
    }
  }
}`

interface SponsorableNode {
  __typename: string
  databaseId?: number
  login?: string
  avatarUrl?: string
}

interface SponsorshipNode {
  id: unknown
  createdAt: string
  isActive: unknown
  isOneTimePayment: boolean
  privacyLevel: 'PUBLIC' | 'PRIVATE'
  tier?: { monthlyPriceInCents?: unknown, isOneTime?: unknown } | null
}

interface ViewerNode {
  databaseId: number
  login: string
  avatarUrl: string
}

interface QueryResult {
  viewer: (ViewerNode & {
    sponsorshipsAsSponsor: {
      pageInfo: { hasNextPage: boolean, endCursor: string | null }
      nodes: ((SponsorshipNode & { sponsorable: SponsorableNode | null }) | null)[]
    }
  }) | null
}

type LookupResult = { viewer: ViewerNode | null } & {
  [field in typeof OWNER_FIELD[Sponsorable['type']]]?: {
    __typename: string
    sponsorshipForViewerAsSponsor: (SponsorshipNode & { sponsorable: SponsorableNode | null }) | null
  } | null
}

interface ViewerResult {
  viewer: { databaseId: number, login: string, avatarUrl: string } | null
}

/** The viewer as GitHub holds them now. A GitHub token belongs to a person, never to an organisation. */
export async function fetchViewer(github: GitHubClient): Promise<Account> {
  const { data }: GraphQLResult<ViewerResult> = await github.graphql<ViewerResult>('query { viewer { databaseId login avatarUrl } }')
  const viewer = data?.viewer
  if (!viewer || typeof viewer.databaseId !== 'number' || !viewer.login || !viewer.avatarUrl) {
    throw new GitHubError(502)
  }
  return { id: viewer.databaseId, login: viewer.login, type: 'User', avatarUrl: viewer.avatarUrl }
}

function toAccount(node: SponsorableNode | null): Account | null {
  if (!node || typeof node.databaseId !== 'number' || !node.login || !node.avatarUrl) {
    return null
  }
  if (node.__typename !== 'User' && node.__typename !== 'Organization') {
    return null
  }
  return { id: node.databaseId, login: node.login, type: node.__typename, avatarUrl: node.avatarUrl }
}

function toViewer(node: ViewerNode): Account {
  return { id: node.databaseId, login: node.login, type: 'User', avatarUrl: node.avatarUrl }
}

function priceOf(tier: { monthlyPriceInCents?: unknown } | null | undefined): number | null {
  const price = tier?.monthlyPriceInCents
  return typeof price === 'number' && Number.isSafeInteger(price) && price >= 0 && price <= MAX_PRICE_IN_CENTS ? price : null
}

export interface CheckedSponsorship {
  /** The node ID, or null when it is missing, empty or too long to be one. */
  nodeId: string | null
  /** The sponsorship when it has a node ID, is active, and its recipient is a user or organisation with an ID, login and avatar. */
  sponsorship: ViewerSponsorship | null
}

/**
 * What the single lookup found: `missing` when GitHub has no account by that login, `none` when it
 * has one the viewer does not sponsor, and `found` when a sponsorship node came back, which the
 * node checks may still refuse.
 */
export interface SponsorshipLookup {
  viewer: Account
  state: 'found' | 'none' | 'missing'
  sponsorship: CheckedSponsorship | null
}

/** Checks one sponsorship node GitHub gave, read with its recipient. */
export function toViewerSponsorship(node: SponsorshipNode, sponsorable: SponsorableNode | null, { withPrice = false } = {}): CheckedSponsorship {
  const nodeId = typeof node.id === 'string' && node.id && node.id.length <= MAX_NODE_ID_LENGTH ? node.id : null
  const to = toAccount(sponsorable)
  if (!nodeId || node.isActive !== true || !to) {
    return { nodeId, sponsorship: null }
  }
  return {
    nodeId,
    sponsorship: {
      nodeId,
      createdAt: new Date(node.createdAt),
      isOneTimePayment: node.isOneTimePayment,
      isPrivate: node.privacyLevel !== 'PUBLIC',
      to,
      ...(withPrice ? { priceInCents: priceOf(node.tier) } : {}),
    },
  }
}

/**
 * The viewer's active sponsorships, from `viewer.sponsorshipsAsSponsor`. The tier's price is
 * requested only `withPrice`, when sponsorships are placed.
 */
export async function fetchViewerSponsorships(github: GitHubClient, { withPrice = false } = {}): Promise<{ viewer: Account, sponsorships: ViewerSponsorship[] }> {
  const QUERY = query(withPrice)
  const sponsorships: ViewerSponsorship[] = []
  let viewer: Account | null = null
  let after: string | null = null
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data }: GraphQLResult<QueryResult> = await github.graphql<QueryResult>(QUERY, { after })
    if (!data?.viewer) {
      throw new GitHubError(502)
    }
    viewer = toViewer(data.viewer)
    const connection: NonNullable<QueryResult['viewer']>['sponsorshipsAsSponsor'] = data.viewer.sponsorshipsAsSponsor
    for (const node of connection.nodes) {
      const sponsorship = node ? toViewerSponsorship(node, node.sponsorable, { withPrice }).sponsorship : null
      if (sponsorship) {
        sponsorships.push(sponsorship)
      }
    }
    if (!connection.pageInfo.hasNextPage || !connection.pageInfo.endCursor) {
      break
    }
    after = connection.pageInfo.endCursor
  }
  return { viewer: viewer!, sponsorships }
}

/**
 * The viewer's sponsorship of one account, from `sponsorshipForViewerAsSponsor` on the user or
 * organisation `recipient` names. Only `__typename` is read from the account itself, because its
 * other fields need `read:org` on an organisation; the recipient comes from the sponsorship's
 * `sponsorable`. The tier's price is requested only `withPrice`, when it is placed.
 *
 * @throws a `GitHubError` with `502` when GitHub's answer is incomplete or its node ID unreadable.
 */
export async function fetchViewerSponsorship(github: GitHubClient, recipient: Sponsorable, { withPrice = false } = {}): Promise<SponsorshipLookup> {
  const field = OWNER_FIELD[recipient.type]
  const { data, errors } = await github.graphql<LookupResult>(lookupQuery(field, withPrice), { login: recipient.login })
  if (!data?.viewer) {
    throw new GitHubError(502)
  }
  const viewer = toViewer(data.viewer)
  const owner = data[field] ?? null
  const state = lookupState(errors, [field], owner)
  if (state === 'missing') {
    return { viewer, state: 'missing', sponsorship: null }
  }
  if (state === 'failed' || !owner) {
    throw new GitHubError(502)
  }
  const node = owner.sponsorshipForViewerAsSponsor
  if (!node) {
    return { viewer, state: 'none', sponsorship: null }
  }
  const checked = toViewerSponsorship(node, node.sponsorable, { withPrice })
  if (!checked.nodeId) {
    throw new GitHubError(502)
  }
  return { viewer, state: 'found', sponsorship: checked }
}
