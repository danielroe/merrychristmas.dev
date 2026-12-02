const COMMAND_LINE_AGENT = /^(?:curl|wget2?|httpie|xh)\/\S/i

/**
 * Whether a request comes from a command-line HTTP client that should get the tree as text.
 * Only a short allowlist of clients qualifies, and only when the request carries nothing a
 * browser, crawler or link-preview fetcher sends: no HTML in `Accept` and no `Sec-Fetch-*`.
 */
export function isCommandLineClient(headers: Headers): boolean {
  if (!COMMAND_LINE_AGENT.test(headers.get('user-agent') ?? '')) {
    return false
  }
  if (/\b(?:text\/html|application\/xhtml\+xml)\b/i.test(headers.get('accept') ?? '')) {
    return false
  }
  return !headers.has('sec-fetch-mode') && !headers.has('sec-fetch-dest')
}

/** The request headers that choose between the page and the text at `/`. */
export const TERMINAL_VARY = 'User-Agent, Accept, Sec-Fetch-Mode, Sec-Fetch-Dest'
