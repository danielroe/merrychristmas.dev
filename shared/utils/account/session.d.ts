declare module '#auth-utils' {
  interface User {
    /** GitHub account ID. */
    id: number
    login: string
    avatarUrl: string
    /** Set when the account was on the totals allowlist at sign-in. The totals route checks the allowlist again. */
    readsTotals?: true
    /** Set when the account was on the admin allowlist at sign-in. The admin routes check the allowlist again. */
    moderates?: true
  }

  interface SecureSessionData {
    /** The token the GitHub API calls carry. */
    githubToken: string
    /** When GitHub stops accepting `githubToken`, in epoch milliseconds. Absent for a token that does not expire. */
    githubTokenExpiresAt?: number
    /** The token GitHub trades for a new access token, which it issues only to an app whose tokens expire. */
    githubRefreshToken?: string
    /** When GitHub stops accepting `githubRefreshToken`, in epoch milliseconds. */
    githubRefreshExpiresAt?: number
  }

  interface UserSession {
    /** When the visitor signed in, in epoch milliseconds. Refreshing the token does not move the session's end. */
    signedInAt?: number
    /**
     * When the GitHub access token stops working, in epoch milliseconds, for the browser to refresh
     * it before its reads. A moment, never the token, which stays in `secure`.
     */
    githubTokenExpiresAt?: number
  }
}

export {}
