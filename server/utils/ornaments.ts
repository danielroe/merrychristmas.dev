import { eq, sql } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import type { OrnamentMessageKey } from '../../shared/utils/ornament-messages'
import { customMessageBans, gifts } from '../database/schema'
import { isAutomated } from './automated'
import { assertAccountAge, decideMessage, isBanned } from './custom-messages'
import type { DecideMessage } from './custom-messages'
import type { Database } from './database'
import { createGiftId, createSourceHash, ornamentSourceKey } from './gift-id'
import type { GitHubClient } from './github'
import { refreshRecipientHandles } from './handles'
import { declinedAmong, optedOutAmong, withdrawRefused } from './recipients'
import { anonymousNonce, defaultPublishContext, publishAt } from './publish'
import { recordSenderLogin } from './sender-logins'
import type { PublishContext } from './publish'
import type { Account } from './sponsorships'

export interface HangOrnamentRequest {
  to: string
  message: OrnamentMessageKey
  /** A normalised message of the sender's own, for an open ornament only. */
  customMessage?: string
  anonymous: boolean
}

/** How messages of a sender's own are checked. Without it, they are refused. */
interface CustomMessageChecks {
  /** Null when the decision model cannot be reached. */
  decide: DecideMessage | null
}

interface RestAccount {
  id: number
  login: string
  type: string
  avatar_url: string
}

/** A GitHub user or organisation, read with the signed-in user's token. */
async function fetchRecipient(github: GitHubClient, login: string): Promise<Account> {
  const response = await github.rest(['users', login])
  if (response.status === 404) {
    throw createError({ status: 404, message: 'There is no GitHub user or organisation with that name.' })
  }
  if (!response.ok) {
    throw createError({ status: 502, message: 'GitHub could not be reached. Try again in a moment.' })
  }
  const account = await response.json() as RestAccount
  if (account.type !== 'User' && account.type !== 'Organization') {
    throw createError({ status: 422, message: 'Ornaments can only be hung for a GitHub user or organisation.' })
  }
  return { id: account.id, login: account.login, type: account.type, avatarUrl: account.avatar_url }
}

/**
 * Hangs the signed-in user's one ornament for a recipient. An anonymous one becomes public after a
 * random delay. A message of the sender's own is hung only once the decision model accepts it.
 */
export async function hangOrnament(
  db: Database,
  github: GitHubClient,
  secret: string,
  sender: Account,
  request: HangOrnamentRequest,
  context: PublishContext = defaultPublishContext,
  checks?: CustomMessageChecks,
): Promise<{ id: string }> {
  if (request.customMessage !== undefined && !checks) {
    throw createError({ status: 403, message: 'Ornaments use one of the preset messages for now.', data: { reason: 'custom-off' } })
  }
  const recipient = await fetchRecipient(github, request.to)
  if (recipient.id === sender.id) {
    throw createError({ status: 422, message: 'Ornaments are for thanking someone else.' })
  }
  const sourceHash = await createSourceHash(secret, 'ornament', ornamentSourceKey(sender.id, recipient.id))
  const findExisting = async () => (await db.select({ id: gifts.id, publishAt: gifts.publishAt }).from(gifts).where(eq(gifts.sourceHash, sourceHash)).limit(1))[0]
  const alreadyHung = (existing: Awaited<ReturnType<typeof findExisting>>) => createError({
    status: 409,
    message: `You have already hung an ornament for ${recipient.login}.`,
    data: { id: existing && existing.publishAt <= context.now() ? existing.id : null },
  })
  const existing = await findExisting()
  if (existing) {
    throw alreadyHung(existing)
  }
  if (isAutomated(recipient)) {
    throw createError({ status: 422, message: `${recipient.login} is an automated account, so it cannot be thanked.` })
  }
  const refuse = (reason: 'declined' | 'opted-out') => createError({
    status: 403,
    message: reason === 'declined'
      ? `${recipient.login} removed your ornament, so you cannot hang another.`
      : `${recipient.login} does not take gifts on this tree.`,
    data: { reason },
  })
  if ((await declinedAmong(db, secret, [sourceHash])).size > 0) {
    throw refuse('declined')
  }
  if ((await optedOutAmong(db, [recipient.id])).size > 0) {
    throw refuse('opted-out')
  }
  let customMessageScore: number | null = null
  if (request.customMessage !== undefined && checks) {
    if (await isBanned(db, sender.id)) {
      throw createError({ status: 403, message: 'You cannot write your own messages. Choose one of ours instead.', data: { reason: 'banned' } })
    }
    await assertAccountAge(github, context.now())
    customMessageScore = (await decideMessage(db, sender, checks.decide, request.customMessage, context.now())).score
  }
  const nonce = request.anonymous ? anonymousNonce(context) : null
  const id = await createGiftId(secret, 'ornament', sourceHash, nonce)
  const inserted = await db.insert(gifts).values({
    id,
    anonymousNonce: nonce,
    sourceHash,
    placedAt: context.now(),
    publishAt: publishAt(request.anonymous, context),
    kind: 'ornament',
    senderId: sender.id,
    senderLogin: sender.login,
    senderType: sender.type,
    senderAvatarUrl: sender.avatarUrl,
    recipientId: recipient.id,
    recipientLogin: recipient.login,
    recipientType: recipient.type,
    recipientAvatarUrl: recipient.avatarUrl,
    anonymous: request.anonymous,
    message: request.message,
    customMessage: customMessageScore === null ? null : request.customMessage,
    customMessageScore,
    customMessageHidden: customMessageScore === null ? false : sql`exists (select 1 from ${customMessageBans} where ${customMessageBans.accountId} = ${sender.id})`,
  }).onConflictDoNothing().returning({ id: gifts.id })
  if (inserted.length === 0) {
    throw alreadyHung(await findExisting())
  }
  const withdrawn = await withdrawRefused(db, secret, [{ sourceHash, recipientId: recipient.id }])
  if (withdrawn.size > 0) {
    throw refuse(withdrawn.get(sourceHash)!)
  }
  await refreshRecipientHandles(db, github, [recipient], context.now())
  if (!request.anonymous) {
    await recordSenderLogin(db, { id: sender.id, login: sender.login, type: sender.type, avatarUrl: sender.avatarUrl }, context.now())
  }
  return { id }
}
