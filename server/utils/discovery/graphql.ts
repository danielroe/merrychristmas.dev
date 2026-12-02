import type { NamedAccount, SponsorProfile } from '../../../shared/utils/discovery/types'
import type { GitHubClient, GraphQLError } from '../github'
import type { GitHubRepoRef } from './repository'

/** Repositories per name query. Aliased `repository` fields cost one point per query. */
export const REPOSITORY_BATCH_SIZE = 50
/** The most IDs `nodes(ids:)` accepts. */
export const PROFILE_BATCH_SIZE = 100
/** Accounts per `repositoryOwner` query. */
export const ACCOUNT_BATCH_SIZE = 50

/**
 * - `found`: the repository is public, with its canonical name.
 * - `missing`: GitHub reports `NOT_FOUND` for it.
 * - `private`: it exists but is not public, so nothing about it is shared.
 * - `unknown`: GitHub gave no authoritative answer, so nothing about it is cached.
 */
export type RepositoryResult
  = | { kind: 'found', canonicalName: string }
    | { kind: 'missing' | 'private' | 'unknown' }

export type LookupState = 'ok' | 'missing' | 'failed'

/**
 * How the field at `path` came back. Any error at, above or inside it means the lookup failed,
 * unless the field is null and every such error is `NOT_FOUND` at exactly that path. A null field
 * without an error also counts as failed, so nothing is cached for it.
 */
export function lookupState(errors: GraphQLError[], path: (string | number)[], value: unknown): LookupState {
  const affecting = errors.filter(error => !error.path || error.path.every((segment, i) => i >= path.length || segment === path[i]))
  if (affecting.length === 0) {
    return value === null || value === undefined ? 'failed' : 'ok'
  }
  const missing = (value === null || value === undefined) && affecting.every(error =>
    error.type === 'NOT_FOUND' && error.path?.length === path.length)
  return missing ? 'missing' : 'failed'
}

/**
 * Reads each repository's canonical name and whether it is public, batched with aliases. Funding
 * is read separately, because `Repository.fundingLinks` needs the `public_repo` scope.
 */
export async function fetchRepositories(github: GitHubClient, repos: GitHubRepoRef[]): Promise<RepositoryResult[]> {
  const variables: Record<string, string> = {}
  const definitions: string[] = []
  const fields: string[] = []
  repos.forEach((repo, i) => {
    variables[`o${i}`] = repo.owner
    variables[`n${i}`] = repo.name
    definitions.push(`$o${i}: String!, $n${i}: String!`)
    fields.push(`r${i}: repository(owner: $o${i}, name: $n${i}) { nameWithOwner isPrivate }`)
  })
  const query = `query(${definitions.join(', ')}) { ${fields.join(' ')} }`
  type Repo = { nameWithOwner: string, isPrivate: boolean } | null
  const { data, errors } = await github.graphql<Record<string, Repo>>(query, variables)
  return repos.map((_, i): RepositoryResult => {
    const alias = `r${i}`
    const repo = data?.[alias]
    const state = lookupState(errors, [alias], repo)
    if (state !== 'ok' || !repo) {
      return { kind: state === 'missing' ? 'missing' : 'unknown' }
    }
    if (repo.isPrivate) {
      return { kind: 'private' }
    }
    if (typeof repo.nameWithOwner !== 'string') {
      return { kind: 'unknown' }
    }
    return { kind: 'found', canonicalName: repo.nameWithOwner }
  })
}

const PROFILES_QUERY = `query($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on User { databaseId hasSponsorsListing sponsors(first: 1) { totalCount } }
    ... on Organization { databaseId hasSponsorsListing sponsors(first: 1) { totalCount } }
  }
}`

export interface ProfilesResult {
  profiles: SponsorProfile[]
  /** Node IDs GitHub reports as `NOT_FOUND`. */
  notFound: string[]
}

/** Reads whether each account has a Sponsors listing, and how many sponsors it has. */
export async function fetchSponsorProfiles(github: GitHubClient, nodeIds: string[]): Promise<ProfilesResult> {
  type Node = { databaseId?: number, hasSponsorsListing?: boolean, sponsors?: { totalCount: number } } | null
  const { data, errors } = await github.graphql<{ nodes: Node[] }>(PROFILES_QUERY, { ids: nodeIds })
  const profiles: SponsorProfile[] = []
  const notFound: string[] = []
  nodeIds.forEach((nodeId, i) => {
    const node = data?.nodes?.[i]
    const state = lookupState(errors, ['nodes', i], node)
    if (state === 'missing') {
      notFound.push(nodeId)
    }
    else if (state === 'ok' && typeof node?.databaseId === 'number') {
      profiles.push({
        id: node.databaseId,
        hasSponsorsListing: node.hasSponsorsListing === true,
        sponsorsCount: typeof node.sponsors?.totalCount === 'number' ? node.sponsors.totalCount : null,
      })
    }
  })
  return { profiles, notFound }
}

export interface FetchedAccount extends NamedAccount {
  profile: SponsorProfile
}

export interface NamedAccountsResult {
  accounts: FetchedAccount[]
  /** Logins GitHub reports as `NOT_FOUND`. */
  notFound: string[]
}

/** Reads the GitHub accounts funding links name, with their Sponsors listings, batched with aliases. */
export async function fetchNamedAccounts(github: GitHubClient, logins: string[]): Promise<NamedAccountsResult> {
  const variables: Record<string, string> = {}
  const definitions: string[] = []
  const fields: string[] = []
  const sponsorable = 'databaseId login avatarUrl hasSponsorsListing sponsors(first: 1) { totalCount }'
  logins.forEach((login, i) => {
    variables[`l${i}`] = login
    definitions.push(`$l${i}: String!`)
    fields.push(`a${i}: repositoryOwner(login: $l${i}) { __typename ... on User { ${sponsorable} } ... on Organization { ${sponsorable} } }`)
  })
  type Owner = { __typename: string, databaseId?: number, login?: string, avatarUrl?: string, hasSponsorsListing?: boolean, sponsors?: { totalCount: number } } | null
  const { data, errors } = await github.graphql<Record<string, Owner>>(`query(${definitions.join(', ')}) { ${fields.join(' ')} }`, variables)
  const accounts: FetchedAccount[] = []
  const notFound: string[] = []
  logins.forEach((login, i) => {
    const owner = data?.[`a${i}`]
    const state = lookupState(errors, [`a${i}`], owner)
    if (state === 'missing') {
      notFound.push(login)
      return
    }
    if (state !== 'ok' || !owner || typeof owner.databaseId !== 'number' || !owner.login || !owner.avatarUrl || (owner.__typename !== 'User' && owner.__typename !== 'Organization')) {
      return
    }
    accounts.push({
      id: owner.databaseId,
      login: owner.login,
      type: owner.__typename,
      avatarUrl: owner.avatarUrl,
      profile: {
        id: owner.databaseId,
        hasSponsorsListing: owner.hasSponsorsListing === true,
        sponsorsCount: typeof owner.sponsors?.totalCount === 'number' ? owner.sponsors.totalCount : null,
      },
    })
  })
  return { accounts, notFound }
}
