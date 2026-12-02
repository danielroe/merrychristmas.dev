import { compileSheet, encodePlan } from 'beasties/compiler'
import type { CompactPlan } from 'beasties/runtime'
import { addVitePlugin, defineNuxtModule } from 'nuxt/kit'

/**
 * Compiles every CSS file the client build emits into a beasties plan, handed to the server as
 * `#beasties/plans`, so a response can inline just the rules its page uses.
 */
export default defineNuxtModule({
  meta: { name: 'critical-css' },
  setup(_options, nuxt) {
    const plans: CompactPlan[] = []

    nuxt.hook('nitro:config', (config) => {
      config.virtual ||= {}
      config.virtual['#beasties/plans'] = () => `export default ${JSON.stringify(plans)}`
    })

    if (nuxt.options.dev) return

    addVitePlugin({
      name: 'nuxt:beasties-plans',
      applyToEnvironment: environment => environment.name === 'client',
      generateBundle(_options, bundle) {
        for (const asset of Object.values(bundle)) {
          if (asset.type !== 'asset' || !asset.fileName.endsWith('.css')) continue
          const css = typeof asset.source === 'string' ? asset.source : new TextDecoder().decode(asset.source)
          plans.push(encodePlan(compileSheet(css, { href: asset.fileName })))
        }
      },
    })
  },
})
