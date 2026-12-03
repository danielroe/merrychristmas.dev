import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { WORDMARK_GLYPHS } from './shared/utils/wordmark.ts'

// Deployments on Vercel, production and preview, refuse to start without the secrets declared as required.
const onVercel = Boolean(process.env.VERCEL)

const pgliteStub = fileURLToPath(new URL('./server/database/pglite-stub.ts', import.meta.url))

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  modules: [
    '@nuxt/eslint',
    '@nuxtjs/html-validator',
    '@nuxt/scripts',
    '@nuxt/fonts',
    '@nuxt/image',
    'nuxt-og-image',
    '@nuxt/test-utils',
    'nuxt-auth-utils',
  ],
  devtools: { enabled: true },
  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'merrychristmas.dev',
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      meta: [
        { name: 'color-scheme', content: 'dark' },
        // Page URLs can carry gift IDs, so a referrer carries the origin alone, even within the site.
        { name: 'referrer', content: 'strict-origin' },
      ],
    },
  },
  css: ['~/assets/css/fonts.css', '~/assets/css/main.css'],
  site: {
    url: 'https://merrychristmas.dev',
    name: 'merrychristmas.dev',
    description: 'Thank the people behind your dependencies.',
  },
  runtimeConfig: {
    /** The signed-in session lasts 30 days from sign-in, in its cookie and in its sealed value. */
    session: { maxAge: 30 * 24 * 60 * 60 },
    /** The key of every gift ID, at least 32 characters. Never change it once gifts exist. */
    giftIdSecret: onVercel ? z.string() : z.string().default(''),
    /** GitHub account IDs, separated by commas, that may read the sponsorship totals. */
    totalsAccountIds: z.string().default(''),
    /** GitHub account IDs, separated by commas, that may review and hide ornament messages. */
    adminAccountIds: z.string().default(''),
    public: {
      /** Whether senders may write an ornament message of their own, and the tree shows them. */
      customMessages: z.boolean().default(false),
      /** Base URL of the gift API that the tree, list and gift pages read. */
      giftsApiBase: z.string().default('/api'),
      /** Where removal requests go, shown on the privacy page. */
      removalContact: z.string().default('daniel@roe.dev'),
      /** Whether pages load Vercel Web Analytics: on Vercel production deployments only. */
      vercelAnalytics: z.boolean().default(process.env.VERCEL_ENV === 'production'),
    },
  },
  routeRules: {
    // On Vercel the home page is prerendered at build time, and a route rule sends command-line
    // clients to the function, which responds with the terminal tree.
    '/': { prerender: !!process.env.VERCEL },
    // The session holds the signed-in account, so no cache may keep it.
    '/api/_auth/session': { headers: { 'cache-control': 'private, no-store' } },
    // The admin page is a 404 for anyone not on the allowlist, so it is rendered for each request.
    '/admin': { prerender: false },
    // Gift share images are checked against the gift on every request, so shared caches must revalidate.
    '/_og/d/**': { headers: { 'cache-control': 'public, no-cache' } },
    '/_og/s/**': { headers: { 'cache-control': 'public, no-cache' } },
    '/_og/r/**': { headers: { 'cache-control': 'public, no-cache' } },
    '/_og/r.png': { headers: { 'cache-control': 'public, no-cache' } },
  },
  experimental: {
    staticRoutes: true,
    early404: true,
    prerenderErrorPages: true,
    // A link fetches its page's code on hover, focus or touch. Links that should feel instant opt back into `prefetch-on="visibility"`.
    defaults: {
      nuxtLink: { prefetchOn: { visibility: false, interaction: true } },
    },
  },
  compatibilityDate: '2025-09-03',
  nitro: {
    // Vercel has the secret to sign the home share image; a static generate has none, so it may
    // prerender the hash-mode image instead.
    prerender: { ignore: onVercel ? ['/_og'] : [] },
    // A deploy requires `DATABASE_URL`, so its database is never the in-process one, and the WASM
    // client does not need to ship in every function.
    alias: onVercel
      ? { '@electric-sql/pglite': pgliteStub, 'drizzle-orm/pglite': pgliteStub }
      : {},
    vercel: {
      functionRules: {
        '/api/discover': { maxDuration: 300, supportsResponseStreaming: true },
      },
      config: {
        version: 3,
        routes: [
          // Vercel's build config accepts `has` and `missing`, which Nitro's type omits.
          {
            src: '^/$',
            has: [{ type: 'header', key: 'user-agent', value: '(?i)^(?:curl|wget2?|httpie|xh)/\\S.*$' }],
            missing: [
              { type: 'header', key: 'accept', value: '(?i)^.*\\b(?:text/html|application/xhtml\\+xml)\\b.*$' },
              { type: 'header', key: 'sec-fetch-mode' },
              { type: 'header', key: 'sec-fetch-dest' },
            ],
            dest: '/__server',
          } as unknown as { src: string, dest: string },
        ],
      },
    },
  },
  vite: {
    optimizeDeps: {
      include: ['tinyaml'],
    },
  },
  hooks: {
    // The lockfile parsers load when a file or repository is read, and analytics only on Vercel production deployments, so pages give the browser no hint to fetch them sooner.
    'build:manifest'(manifest) {
      for (const chunk of Object.values(manifest)) {
        if (/useDiscoverParser\.worker|discovery\/lockfile\/index\.ts$|utils\/vercel-analytics\.ts$/.test(chunk.src ?? chunk.file)) {
          chunk.preload = false
          chunk.prefetch = false
        }
      }
    },
  },
  eslint: {
    config: {
      stylistic: true,
    },
  },
  fonts: {
    // One provider for every family, so each build downloads the same files and serves them itself.
    provider: 'fontsource',
    priority: ['fontsource'],
    defaults: {
      subsets: ['latin', 'latin-ext'],
      styles: ['normal'],
      // Preloading the regular Latin face of each family keeps text from moving when the fonts arrive.
      preload: { subsets: ['latin'], weights: [400] },
    },
    families: [
      // Jacquard 24 sets the wordmark and nothing else.
      { name: 'Jacquard 24', global: true, weights: [400], subsets: ['latin'], glyphs: WORDMARK_GLYPHS },
      { name: 'Jersey 10', global: true, weights: [400] },
      { name: 'Atkinson Hyperlegible Next', global: true, weights: [400, 700], preload: { subsets: ['latin'], weights: [400, 700] } },
    ],
  },
  // Ensure that any HTML validation errors are treated as build errors
  htmlValidator: {
    failOnError: true,
  },
  ogImage: {
    defaults: { width: 1200, height: 630 },
  },
})
