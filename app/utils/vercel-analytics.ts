/** Loads Vercel Web Analytics, which reports each page view through `toAnonymousPageview`. */
export function loadVercelAnalytics() {
  useScriptVercelAnalytics({
    scriptInput: { src: '/_vercel/insights/script.js' },
    scriptOptions: { bundle: false },
    beforeSend: toAnonymousPageview,
  })
}
