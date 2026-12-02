import { defineHandler } from 'nuxt/server'
import { requireAccount } from '../../../utils/account'
import { useDatabase } from '../../../utils/database'
import { listAccountGifts } from '../../../utils/gifts'
import { noStore } from '../../../utils/request'

export default defineHandler(async (event) => {
  noStore(event)
  const { account } = await requireAccount(event)
  return await listAccountGifts(await useDatabase(), account.id)
})
