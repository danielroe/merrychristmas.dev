import { defineHandler } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { useGiftIdSecret } from '../../../utils/gift-id'
import { listAccountSponsorships } from '../../../utils/presents'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore } from '../../../utils/request'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const secret = useGiftIdSecret()
  const db = await useDatabase()
  await enforceRateLimit(db, 'github', account.id)
  return await withGitHubErrors(() => listAccountSponsorships(db, github, secret, account))
})
