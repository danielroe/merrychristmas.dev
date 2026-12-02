import { defineHandler, setResponseStatus } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../utils/account'
import { useDatabase } from '../../utils/database'
import { useGiftIdSecret } from '../../utils/gift-id'
import { hangOrnament } from '../../utils/ornaments'
import { enforceRateLimit } from '../../utils/rate-limit'
import { noStore, readJsonBody } from '../../utils/request'
import { parseOrnamentBody } from '../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const request = parseOrnamentBody(await readJsonBody(event, 4 * 1024))
  const secret = useGiftIdSecret()
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', account.id)
  const result = await withGitHubErrors(() => hangOrnament(db, github, secret, account, request))
  setResponseStatus(event, 201)
  return result
})
