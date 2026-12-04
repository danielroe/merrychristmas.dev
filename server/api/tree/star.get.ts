import { defineHandler } from 'nuxt/server'
import type { TreeStar } from '#shared/types/gift'
import { useDatabase } from '../../utils/database'
import { getTreeStar } from '../../utils/gifts'

/** Who the tree's star shines for today. It changes once a day, so shared caches keep it for five minutes. */
export default defineHandler(async (event) => {
  event.res.headers.set('cache-control', 'public, max-age=0, must-revalidate, s-maxage=300')
  return { star: await getTreeStar(await useDatabase()) } satisfies TreeStar
})
