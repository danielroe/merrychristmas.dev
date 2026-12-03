import { defineHandler, getQuery } from 'nuxt/server'
import { requireAccount, withGitHubErrors } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { searchPeople } from '../../../utils/people'
import { enforceRateLimit } from '../../../utils/rate-limit'
import { optedOutAmong } from '../../../utils/recipients'
import { noStore } from '../../../utils/request'
import { parsePersonSearchQuery } from '../../../utils/validation'

export default defineHandler(async (event) => {
  noStore(event)
  const { account, github } = await requireAccount(event)
  const query = parsePersonSearchQuery(getQuery(event))
  if (!query) {
    return []
  }
  const db = await useDatabase()
  await enforceRateLimit(db, 'search', account.id)
  const people = (await withGitHubErrors(() => searchPeople(github, query))).filter(person => person.id !== account.id)
  const optedOut = await optedOutAmong(db, people.map(person => person.id))
  return people.map(person => optedOut.has(person.id) ? { ...person, acceptsGifts: false as const } : person)
})
