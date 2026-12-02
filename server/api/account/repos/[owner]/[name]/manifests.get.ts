import { defineHandler } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../../../../utils/account'
import { useDatabase } from '../../../../../utils/database'
import { enforceRateLimit } from '../../../../../utils/rate-limit'
import { readRepoManifests } from '../../../../../utils/repos'
import { noStore, repoParams } from '../../../../../utils/request'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const { owner, name } = repoParams(event)
  await enforceRateLimit(await useDatabase(), 'github', account.id)
  return await withGitHubErrors(() => readRepoManifests(github, owner, name))
})
