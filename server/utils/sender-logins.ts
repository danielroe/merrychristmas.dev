import { and, eq, ne, or } from 'drizzle-orm'
import { gifts, senderLogins } from '../database/schema'
import type { Database } from './database'

/** A GitHub account that has placed a gift, as the site last saw it. */
export interface SenderAccount {
  id: number
  login: string
  type: 'User' | 'Organization'
  avatarUrl: string
}

/**
 * Records that `account` holds `login` now: any other login it used before stops resolving to it,
 * and any earlier account's claim on this login is replaced. A login only resolves while the
 * account that confirmed it last still claims it, so one that was given up goes to the account
 * holding it now, or to nobody.
 */
export async function confirmSenderLogin(db: Database, account: SenderAccount, now = new Date()): Promise<void> {
  const login = account.login.toLowerCase()
  await db.delete(senderLogins).where(and(eq(senderLogins.accountId, account.id), ne(senderLogins.login, login)))
  const values = { accountId: account.id, displayLogin: account.login, avatarUrl: account.avatarUrl, type: account.type, confirmedAt: now }
  await db.insert(senderLogins).values({ login, ...values })
    .onConflictDoUpdate({ target: senderLogins.login, set: values })
}

/** The account that most recently confirmed `login`, whatever its case, or null when no account has. */
export async function resolveSenderAccount(db: Database, login: string): Promise<SenderAccount | null> {
  const [row] = await db.select().from(senderLogins).where(eq(senderLogins.login, login.toLowerCase())).limit(1)
  return row ? { id: row.accountId, login: row.displayLogin, type: row.type, avatarUrl: row.avatarUrl } : null
}

/** Gives every gift the account placed the login and avatar it has now, so the gifts themselves name it. */
export async function refreshSenderGifts(db: Database, account: SenderAccount): Promise<void> {
  await db.update(gifts).set({ senderLogin: account.login, senderAvatarUrl: account.avatarUrl })
    .where(and(eq(gifts.senderId, account.id), or(ne(gifts.senderLogin, account.login), ne(gifts.senderAvatarUrl, account.avatarUrl))))
}
