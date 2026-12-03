import { defineHandler, getQuery, getRouterParam } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { useGiftIdSecret } from '../../../utils/gift-id'
import { findAccountSponsorship } from '../../../utils/presents'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore } from '../../../utils/request'
import { parseSponsorableQuery } from '../../../utils/validation'

/** The signed-in user's active sponsorship of one account, as a row of the list, or `null`. */
export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const recipient = parseSponsorableQuery(getRouterParam(event, 'login'), getQuery(event))
  const secret = useGiftIdSecret()
  const db = await useDatabase()
  await enforceRateLimit(db, 'github', account.id)
  const sponsorship = await withGitHubErrors(() => findAccountSponsorship(db, github, secret, account, recipient))
  return new Response(JSON.stringify(sponsorship), { headers: { 'content-type': 'application/json; charset=utf-8' } })
})
