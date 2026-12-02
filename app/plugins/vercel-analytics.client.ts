export default defineNuxtPlugin({
  name: 'vercel-analytics',
  setup(nuxtApp) {
    if (!useRuntimeConfig().public.vercelAnalytics) {
      return
    }
    onNuxtReady(async () => {
      const { loadVercelAnalytics } = await import('~/utils/vercel-analytics')
      nuxtApp.runWithContext(loadVercelAnalytics)
    })
  },
})
