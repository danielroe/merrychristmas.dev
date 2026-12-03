import { cachedAccount, forgetAccount, rememberAccount, useRememberedAccount } from '~/composables/useAccountCache'

/**
 * Keeps the signed-in account in this browser so a prerendered tree can show the account menu
 * while the session request is still in flight, and drops it when the session is signed out.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const { user, ready } = useUserSession()
  const remembered = useRememberedAccount()

  function remember(account: NonNullable<typeof user.value>) {
    rememberAccount(account)
    remembered.value = account
  }

  if (user.value) remember(user.value)

  watch(user, (account, previous) => {
    if (account) remember(account)
    else if (previous) {
      forgetAccount()
      remembered.value = null
    }
  })

  watch(ready, (isReady) => {
    if (!isReady || user.value) return
    forgetAccount()
    remembered.value = null
  }, { immediate: true })

  if (nuxtApp.payload.prerenderedAt) {
    nuxtApp.hook('app:mounted', () => {
      if (!user.value && !remembered.value) remembered.value = cachedAccount()
    })
  }
})
