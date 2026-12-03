import { defineHandler } from 'nuxt/server'
import { summariseExample, withoutOptedOut } from '../../../../shared/utils/discovery/examples'
import { useDatabase } from '../../../utils/database'
import { exampleScans } from '../../../utils/discovery/examples'
import { readOptedOutAccounts } from '../../../utils/recipients'
import { noStore } from '../../../utils/request'

/** The example scans on `/discover`, without the accounts that have turned gifts off. */
export default defineHandler(async (event) => {
  noStore(event)
  const optedOut = await readOptedOutAccounts(await useDatabase())
  return (await exampleScans()).map(example => summariseExample(withoutOptedOut(example, optedOut)))
})
