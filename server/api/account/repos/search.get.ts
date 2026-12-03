import { defineHandler, getQuery } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { searchPublicRepos } from '../../../utils/repos'
import { noStore } from '../../../utils/request'
import { parseRepoSearchQuery } from '../../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const query = parseRepoSearchQuery(getQuery(event))
  if (!query) {
    return []
  }
  await enforceRateLimit(await useDatabase(), 'search', account.id)
  return await withGitHubErrors(() => searchPublicRepos(github, query))
})
