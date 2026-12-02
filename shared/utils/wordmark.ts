/** The site's name as the wordmark sets it: the name, then the domain in the accent colour. */
export const WORDMARK = { name: 'merrychristmas', domain: '.dev' } as const

/** Every character the wordmark draws. The wordmark's font file is cut down to these. */
export const WORDMARK_GLYPHS = [...new Set(WORDMARK.name + WORDMARK.domain)].join('')
