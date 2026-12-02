import { defineHandler } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../utils/account'
import { useDatabase } from '../../utils/database'
import { useGiftIdSecret } from '../../utils/gift-id'
import { placePresents } from '../../utils/presents'
import { enforceRateLimit } from '../../utils/rate-limit'
import { noStore, readJsonBody } from '../../utils/request'
import { parsePlacePresentsBody } from '../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const requests = parsePlacePresentsBody(await readJsonBody(event, 16 * 1024))
  const secret = useGiftIdSecret()
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', account.id)
  return await withGitHubErrors(() => placePresents(db, github, secret, account, requests))
})
