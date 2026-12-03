import { defineHandler, getQuery } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { listAccountRepos } from '../../../utils/repos'
import { noStore } from '../../../utils/request'
import { parseRepoPageQuery } from '../../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const page = parseRepoPageQuery(getQuery(event))
  await enforceRateLimit(await useDatabase(), 'github', account.id)
  return await withGitHubErrors(() => listAccountRepos(github, page))
})
