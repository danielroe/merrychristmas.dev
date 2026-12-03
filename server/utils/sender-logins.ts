import { eq, sql } from 'drizzle-orm'
import { senderLogins } from '../database/schema'
import type { Database } from './database'

/** A GitHub account that has placed a gift, as the site last saw it. */
export interface SenderAccount {
  id: number
  login: string
  type: 'User' | 'Organization'
  avatarUrl: string
}

/**
 * Records that `account` holds `login` now, and gives every gift it placed that login and avatar:
 * any other login it used before stops resolving to it, and an earlier account's claim on this
 * login is replaced. One statement, so a failure cannot leave the account with no login at all.
 */
export async function recordSenderLogin(db: Database, account: SenderAccount, now = new Date()): Promise<void> {
  const login = account.login.toLowerCase()
  await db.execute(sql`
    with released as (
      delete from "sender_logins" where "account_id" = ${account.id} and "login" <> ${login}
    ), claimed as (
      insert into "sender_logins" ("login", "account_id", "display_login", "avatar_url", "type", "confirmed_at")
      values (${login}, ${account.id}, ${account.login}, ${account.avatarUrl}, ${account.type}, ${now.toISOString()}::timestamptz)
      on conflict ("login") do update set
        "account_id" = excluded."account_id",
        "display_login" = excluded."display_login",
        "avatar_url" = excluded."avatar_url",
        "type" = excluded."type",
        "confirmed_at" = excluded."confirmed_at"
    )
    update "gifts" set "sender_login" = ${account.login}, "sender_avatar_url" = ${account.avatarUrl}
    where "sender_id" = ${account.id} and ("sender_login" <> ${account.login} or "sender_avatar_url" <> ${account.avatarUrl})
  `)
}

/** The account that recorded `login` last, whatever its case, or null when no account has. */
export async function resolveSenderAccount(db: Database, login: string): Promise<SenderAccount | null> {
  const [row] = await db.select().from(senderLogins).where(eq(senderLogins.login, login.toLowerCase())).limit(1)
  return row ? { id: row.accountId, login: row.displayLogin, type: row.type, avatarUrl: row.avatarUrl } : null
}
