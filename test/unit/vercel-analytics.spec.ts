import { describe, expect, it, vi } from 'vitest'
import { getVercelAnalyticsConfig } from '../../modules/vercel-analytics'

vi.mock('nuxt/kit', () => ({
  addTemplate: vi.fn(),
  defineNuxtModule: <T>(module: T) => module,
}))

describe('getVercelAnalyticsConfig', () => {
  it('reads the analytics paths from the Vercel client config as paths on the site', () => {
    const clientConfig = JSON.stringify({
      analytics: {
        scriptSrc: 'abc/script.js',
        viewEndpoint: 'abc/view',
        eventEndpoint: 'abc/event',
        sessionEndpoint: '/abc/session',
      },
      speedInsights: { scriptSrc: 'def/script.js', endpoint: 'def/vitals' },
    })

    expect(getVercelAnalyticsConfig(clientConfig)).toEqual({
      scriptSrc: '/abc/script.js',
      viewEndpoint: '/abc/view',
      eventEndpoint: '/abc/event',
      sessionEndpoint: '/abc/session',
    })
  })

  it('returns no paths without a valid client config', () => {
    expect(getVercelAnalyticsConfig(undefined)).toEqual({})
    expect(getVercelAnalyticsConfig('not json')).toEqual({})
    expect(getVercelAnalyticsConfig(JSON.stringify({ analytics: { scriptSrc: '' } }))).toEqual({})
  })
})
