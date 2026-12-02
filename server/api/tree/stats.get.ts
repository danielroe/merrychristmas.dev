import { defineHandler } from 'nuxt/server'
import { useDatabase } from '../../utils/database'
import { getTreeStats } from '../../utils/gifts'

/** The tree's stats without its gift IDs, shared-cached for up to 15 seconds and revalidated by browsers. */
export default defineHandler(async (event) => {
  event.res.headers.set('cache-control', 'public, max-age=0, must-revalidate, s-maxage=15')
  return await getTreeStats(await useDatabase())
})
