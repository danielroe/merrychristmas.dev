/**
 * How long a GitHub access token must outlast the work a request does with it: a scan may stream
 * for four minutes, and nothing else comes close. The server refreshes a token this close to its
 * end before using it, and the browser refreshes one this close to its end before reading, so the
 * two never trade the same refresh token at once.
 */
export const GITHUB_TOKEN_REFRESH_MARGIN_MS = 5 * 60_000
