import type { GiftParty } from '../../shared/types/gift'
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

const query = (withPrice: boolean) => `query($after: String) {
  viewer {
    databaseId
    login
    avatarUrl
    sponsorshipsAsSponsor(first: ${PAGE_SIZE}, after: $after, activeOnly: true) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id
        createdAt
        isActive
        isOneTimePayment
        privacyLevel${withPrice ? '\n        tier { monthlyPriceInCents isOneTime }' : ''}
        sponsorable {
          __typename
          ... on User { databaseId login avatarUrl }
          ... on Organization { databaseId login avatarUrl }
        }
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

interface QueryResult {
  viewer: {
    databaseId: number
    login: string
    avatarUrl: string
    sponsorshipsAsSponsor: {
      pageInfo: { hasNextPage: boolean, endCursor: string | null }
      nodes: ({
        id: string
        createdAt: string
        isActive: boolean
        isOneTimePayment: boolean
        privacyLevel: 'PUBLIC' | 'PRIVATE'
        tier?: { monthlyPriceInCents?: unknown, isOneTime?: unknown } | null
        sponsorable: SponsorableNode | null
      } | null)[]
    }
  } | null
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

function priceOf(tier: { monthlyPriceInCents?: unknown } | null | undefined): number | null {
  const price = tier?.monthlyPriceInCents
  return typeof price === 'number' && Number.isSafeInteger(price) && price >= 0 && price <= MAX_PRICE_IN_CENTS ? price : null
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
    viewer = { id: data.viewer.databaseId, login: data.viewer.login, type: 'User', avatarUrl: data.viewer.avatarUrl }
    const connection: NonNullable<QueryResult['viewer']>['sponsorshipsAsSponsor'] = data.viewer.sponsorshipsAsSponsor
    for (const node of connection.nodes) {
      const to = toAccount(node?.sponsorable ?? null)
      if (!node || !to || node.isActive !== true || typeof node.id !== 'string' || !node.id || node.id.length > MAX_NODE_ID_LENGTH) {
        continue
      }
      sponsorships.push({
        nodeId: node.id,
        createdAt: new Date(node.createdAt),
        isOneTimePayment: node.isOneTimePayment,
        isPrivate: node.privacyLevel !== 'PUBLIC',
        to,
        ...(withPrice ? { priceInCents: priceOf(node.tier) } : {}),
      })
    }
    if (!connection.pageInfo.hasNextPage || !connection.pageInfo.endCursor) {
      break
    }
    after = connection.pageInfo.endCursor
  }
  return { viewer: viewer!, sponsorships }
}
