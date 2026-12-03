import { createError, isNuxtError } from 'nuxt/server'
import type { RequestEvent } from 'nuxt/server'
import { createGitHubClient, GitHubError, GitHubRateLimitError } from './github'
import type { GitHubClient } from './github'
import { githubSignIn, SIGN_IN_OVER } from './github-session'
import type { Account } from './sponsorships'

export interface SignedInAccount {
  account: Account
  github: GitHubClient
}

/**
 * The signed-in user and a GitHub client with a token GitHub accepts, renewed once if GitHub
 * refuses it mid-request.
 *
 * @throws a `401` without a session, or once the sign-in is over.
 */
export async function requireAccount(event: RequestEvent): Promise<SignedInAccount> {
  const session = await requireUserSession(event)
  const signIn = await githubSignIn(event, session)
  return {
    account: { id: session.user.id, login: session.user.login, type: 'User', avatarUrl: session.user.avatarUrl },
    github: createGitHubClient(signIn.token, { renew: signIn.renew }),
  }
}

/** Maps GitHub failures to errors that name no account, repository or node ID. */
export function toClientError(error: unknown): unknown {
  if (isNuxtError(error)) {
    return error
  }
  if (error instanceof GitHubRateLimitError) {
    return createError({
      status: 429,
      message: 'Your GitHub rate limit is nearly used up. Try again after it resets.',
      data: { resetAt: error.resetAt },
    })
  }
  if (error instanceof GitHubError) {
    return error.status === 401
      ? createError({ status: 401, message: SIGN_IN_OVER })
      : createError({ status: 502, message: 'GitHub could not be reached. Try again in a moment.' })
  }
  return error
}

/** Runs `task`, rethrowing GitHub failures as client-safe errors. */
export async function withGitHubErrors<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task()
  }
  catch (error) {
    throw toClientError(error)
  }
}
