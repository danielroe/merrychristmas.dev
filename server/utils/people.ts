import { createError } from 'nuxt/server'
import type { FoundPerson } from '../../shared/utils/account/types'
import { isGitHubLogin } from '../../shared/utils/account/validation'
import type { GitHubClient } from './github'

/** The most accounts a username search returns. */
export const MAX_PERSON_SEARCH_RESULTS = 8

const SPONSORABLE = 'databaseId login avatarUrl hasSponsorsListing sponsors(first: 1) { totalCount }'
const OWNER = `__typename ... on User { ${SPONSORABLE} } ... on Organization { ${SPONSORABLE} }`
/**
 * The exact login, read directly so an account the search index has not caught up with is still
 * found, and the Sponsors listing of every account the search found. GraphQL's own user search is
 * not used: reading an organisation in its results needs the `read:org` scope.
 */
const PROFILES_QUERY = `query($login: String!, $ids: [ID!]!) {
  exact: repositoryOwner(login: $login) { ${OWNER} }
  nodes(ids: $ids) { ${OWNER} }
}`

interface RestUser {
  login: string
  id: number
  node_id: string
  avatar_url: string
  type: string
}

type Owner = {
  __typename?: string
  databaseId?: number
  login?: string
  avatarUrl?: string
  hasSponsorsListing?: boolean
  sponsors?: { totalCount: number }
} | null

/**
 * GitHub users and organisations whose username matches `query`, the exact match first, with
 * whether each has a Sponsors listing.
 */
export async function searchPeople(github: GitHubClient, query: string): Promise<FoundPerson[]> {
  const response = await github.search(['users'], {
    query: { q: `${query} in:login`, per_page: MAX_PERSON_SEARCH_RESULTS },
  })
  if (response.status === 422) {
    return []
  }
  if (!response.ok) {
    throw createError({ status: 502, message: 'GitHub could not search its accounts.' })
  }
  const items = ((await response.json() as { items?: RestUser[] }).items ?? [])
    .filter(user => (user.type === 'User' || user.type === 'Organization') && isGitHubLogin(user.login))

  const { data } = await github.graphql<{ exact?: Owner, nodes?: Owner[] }>(PROFILES_QUERY, {
    login: query,
    ids: items.map(user => user.node_id),
  })
  const profiles = new Map<number, FoundPerson>()
  for (const owner of [data?.exact ?? null, ...(data?.nodes ?? [])]) {
    const person = toFoundPerson(owner)
    if (person) profiles.set(person.id, person)
  }

  const exact = toFoundPerson(data?.exact ?? null)
  const found = items.map(user => profiles.get(user.id) ?? fromRestUser(user))
  return [...new Map([...(exact ? [exact] : []), ...found].map(person => [person.id, person])).values()]
    .slice(0, MAX_PERSON_SEARCH_RESULTS)
}

/** An account the profiles query could not read, shown without a Sponsors listing. */
function fromRestUser(user: RestUser): FoundPerson {
  return {
    id: user.id,
    login: user.login,
    type: user.type as FoundPerson['type'],
    avatarUrl: user.avatar_url,
    hasSponsorsListing: false,
    sponsorsCount: null,
  }
}

function toFoundPerson(owner: Owner): FoundPerson | null {
  if (!owner || typeof owner.databaseId !== 'number' || !isGitHubLogin(owner.login) || typeof owner.avatarUrl !== 'string') {
    return null
  }
  if (owner.__typename !== 'User' && owner.__typename !== 'Organization') {
    return null
  }
  return {
    id: owner.databaseId,
    login: owner.login,
    type: owner.__typename,
    avatarUrl: owner.avatarUrl,
    hasSponsorsListing: owner.hasSponsorsListing === true,
    sponsorsCount: typeof owner.sponsors?.totalCount === 'number' ? owner.sponsors.totalCount : null,
  }
}
