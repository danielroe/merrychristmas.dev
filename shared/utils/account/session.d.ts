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
    githubToken: string
  }
}

export {}
