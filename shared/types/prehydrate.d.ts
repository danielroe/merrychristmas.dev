declare global {
  interface Window {
    /** The account the home page's pre-hydration script validated, for the client plugin to show before hydration. */
    __mcAccount?: { id: number, login: string, avatarUrl: string }
  }
}

export {}
