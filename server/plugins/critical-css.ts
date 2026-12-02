import { createProcessor } from 'beasties/runtime'
import { definePlugin } from 'nitro'
import plans from '#beasties/plans'

const STYLESHEET_LINK = /<link\b[^>]*\brel="stylesheet"[^>]*>/g
const DISABLED = /\sdisabled(?=[\s/>])/
const SKIP_ATTRIBUTE = ' data-beasties-skip'

/**
 * Nuxt inlines the styles of the components a page renders and leaves the stylesheets that
 * pages share as ordinary, render-blocking links. Inline the rules a page actually uses from
 * those, and load the rest without blocking; beasties' noscript fallback keeps the links for
 * clients that run no JavaScript.
 *
 * Stylesheets Nuxt inlined are marked `disabled`, and keeping them that way is what tells us
 * a document has its own CSS inline already.
 */
export default definePlugin((nitroApp) => {
  if (!plans.length) return
  const processor = createProcessor(plans, { preload: 'media' })

  nitroApp.hooks.hook('render:document', (document) => {
    let inlined = false
    const marked = document.html.replace(STYLESHEET_LINK, (tag) => {
      if (!DISABLED.test(tag)) return tag
      inlined = true
      return tag.replace('<link', `<link${SKIP_ATTRIBUTE}`)
    })
    if (!inlined) return
    document.html = processor.process(marked).replaceAll(SKIP_ATTRIBUTE, '')
  })
})
