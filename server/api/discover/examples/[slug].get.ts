import { createError, defineHandler, getRouterParam } from 'nuxt/server'
import { isExampleSlug, withoutOptedOut } from '../../../../shared/utils/discovery/examples'
import { useDatabase } from '../../../utils/database'
import { exampleScan } from '../../../utils/discovery/examples'
import { readOptedOutAccounts } from '../../../utils/recipients'
import { noStore } from '../../../utils/request'

/** One example scan, without the accounts that have turned gifts off. */
export default defineHandler(async (event) => {
  noStore(event)
  const slug = getRouterParam(event, 'slug')
  const example = isExampleSlug(slug) ? await exampleScan(slug) : undefined
  if (!example) {
    throw createError({ status: 404, message: 'That example scan does not exist.' })
  }
  return withoutOptedOut(example, await readOptedOutAccounts(await useDatabase()))
})
