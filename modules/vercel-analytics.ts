import { join } from 'node:path'
import { addTemplate, defineNuxtModule } from 'nuxt/kit'

/**
 * Exposes the Web Analytics paths that Vercel provides at build time as `#vercel-analytics`.
 */
export default defineNuxtModule({
  meta: {
    name: 'vercel-analytics',
  },
  setup(_, nuxt) {
    addTemplate({
      filename: 'vercel-analytics.ts',
      write: true,
      getContents: () =>
        `export const vercelAnalytics: Partial<Record<'scriptSrc' | 'viewEndpoint' | 'eventEndpoint' | 'sessionEndpoint', string>> = ${JSON.stringify(getVercelAnalyticsConfig(process.env.VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG))}`,
    })
    nuxt.options.alias['#vercel-analytics'] = join(nuxt.options.buildDir, 'vercel-analytics')
  },
})

/** The analytics paths in Vercel's build-time client config, each read as a path on the site. */
export function getVercelAnalyticsConfig(clientConfig: string | undefined) {
  try {
    const analytics = JSON.parse(clientConfig || '{}').analytics ?? {}
    const config: Record<string, string> = {}
    for (const key of ['scriptSrc', 'viewEndpoint', 'eventEndpoint', 'sessionEndpoint']) {
      const value = analytics[key]
      if (typeof value === 'string' && value) {
        config[key] = value.startsWith('/') ? value : `/${value}`
      }
    }
    return config
  }
  catch {
    return {}
  }
}
