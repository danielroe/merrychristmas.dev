import type { Database } from './database'
import { isAgent } from './discovery/agents'
import { isBotLogin } from './discovery/contributors'
import { automationAmong } from './discovery/identity'
import type { GitHubClient } from './github'

/** The most accounts one check reads the activity of. */
const AUTOMATION_CHECK_LIMIT = 4

/** Whether the account is one nobody can thank: an AI agent, or a bot login. */
export function isAutomated(account: { id: number, login: string }): boolean {
  return isAgent(account.id) || isBotLogin(account.login)
}

export interface AutomatedCheckOptions {
  now?: Date
  /** The most accounts whose activity is read, in the order given; any beyond it are left unread. */
  limit?: number
}

/**
 * The accounts among these that are nobody to thank: AI agents and bot logins, decided from the
 * account ID and login alone, and accounts whose recent activity reads as automation, which is read
 * from GitHub for at most `limit` accounts that no earlier check has cached. An account left unread
 * is kept, because nothing is known about its activity.
 */
export async function automatedAccountIds(db: Database, github: GitHubClient, accounts: { id: number, login: string }[], { now = new Date(), limit = AUTOMATION_CHECK_LIMIT }: AutomatedCheckOptions = {}): Promise<Set<number>> {
  const ids = new Set(accounts.filter(isAutomated).map(account => account.id))
  const unchecked = accounts.filter(account => !ids.has(account.id))
  if (unchecked.length > 0) {
    const automation = await automationAmong(db, github, unchecked.map(account => account.login), { now, canContinue: () => true, limit })
    for (const account of unchecked) {
      if (automation.has(account.login.toLowerCase())) {
        ids.add(account.id)
      }
    }
  }
  return ids
}
