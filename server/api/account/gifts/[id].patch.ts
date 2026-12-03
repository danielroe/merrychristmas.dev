import { createError, defineHandler, getRouterParam } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../../utils/account'
import { useGiftView } from '../../../utils/custom-messages'
import { useDatabase } from '../../../utils/database'
import { useGiftIdSecret } from '../../../utils/gift-id'
import { setGiftAnonymous } from '../../../utils/gifts'
import { defaultPublishContext } from '../../../utils/publish'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { noStore, readJsonBody } from '../../../utils/request'
import { recordSenderLogin } from '../../../utils/sender-logins'
import { fetchViewer } from '../../../utils/sponsorships'
import { parseAnonymousBody, parseGiftIdParam } from '../../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const id = parseGiftIdParam(getRouterParam(event, 'id'))
  const anonymous = parseAnonymousBody(await readJsonBody(event, 1024))
  const secret = useGiftIdSecret()
  const db = await useDatabase()
  await enforceRateLimit(db, 'mutation', account.id)
  const sender = anonymous ? null : await withGitHubErrors(() => fetchViewer(github))
  const result = await setGiftAnonymous(db, secret, account.id, id, anonymous, defaultPublishContext, useGiftView())
  if (!result.ok) {
    throw result.reason === 'locked'
      ? createError({ status: 409, message: 'This present is for a private sponsorship, so it stays anonymous.' })
      : createError({ status: 404, message: 'Gift not found.' })
  }
  if (sender && result.changed && result.gift.kind === 'present') {
    await recordSenderLogin(db, sender)
  }
  return result.gift
})
