import { createError, defineHandler } from 'nuxt/server'
import type { ResultCard, SignedResultCard } from '../../../shared/utils/result-card'
import { isRepoFullName, MAX_CARD_LOGINS } from '../../../shared/utils/result-card'
import { requireAccount, withGitHubErrors } from '../../utils/account'
import { useDatabase } from '../../utils/database'
import { publicGiftLogins } from '../../utils/gifts'
import type { GitHubClient } from '../../utils/github'
import { enforceRateLimit } from '../../utils/rate-limit'
import { noStore, readJsonBody } from '../../utils/request'
import { resultCardSecret, signResultCard } from '../../utils/result-card'
import { parseCardBody } from '../../utils/validation'

/** The repository's `owner/name` as GitHub writes it, once it is known to be public. */
async function publicRepo(github: GitHubClient, repo: string): Promise<string> {
  const [owner, name] = repo.split('/') as [string, string]
  const response = await github.rest(['repos', owner, name])
  const found = response.ok ? await response.json() as { full_name?: unknown, private?: unknown } : null
  if (!found || found.private !== false || !isRepoFullName(found.full_name)) {
    throw createError({ status: 400, message: 'Only a public repository can be named on a card.' })
  }
  return found.full_name
}

/**
 * The signed link to a share card for a scan's result. The scan's own counts come from the request,
 * but who was thanked does not: the people it names are the ones the account has a public gift to
 * now, so a card cannot claim a thank-you that is anonymous, gone, or someone else's. A card that
 * names nobody keeps the count and leaves out the account and every person it thanked.
 */
export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const request = parseCardBody(await readJsonBody(event, 16 * 1024))
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', account.id)
  let repo: string | null = null
  if (request.repo) {
    await enforceRateLimit(db, 'github', account.id)
    const named = request.repo
    repo = await withGitHubErrors(() => publicRepo(github, named))
  }
  const thanked = await publicGiftLogins(db, account.id, request.logins ?? [])
  // The scan found `people` at most, so a card never says it thanked more of them than that.
  const count = Math.min(thanked.length, request.people)
  const listed = request.name && request.listThanks ? thanked.slice(0, Math.min(MAX_CARD_LOGINS, count)) : []
  const card: ResultCard = {
    people: request.people,
    packages: request.packages,
    thanked: count,
    login: request.name ? account.login : null,
    thankedLogins: listed,
    repo,
  }
  const signed: SignedResultCard = { ...card, accountId: request.name ? account.id : null }
  return { path: `/result/${await signResultCard(signed, await resultCardSecret())}`, card }
})
