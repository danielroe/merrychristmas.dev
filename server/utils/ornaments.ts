import { eq } from 'drizzle-orm'
import { createError } from 'nuxt/server'
import type { OrnamentMessageKey } from '../../shared/utils/ornament-messages'
import { gifts } from '../database/schema'
import type { Database } from './database'
import { createGiftId, createSourceHash, ornamentSourceKey } from './gift-id'
import type { GitHubClient } from './github'
import { refreshRecipientHandles } from './handles'
import { declinedAmong, optedOutAmong, withdrawRefused } from './recipients'
import { anonymousNonce, defaultPublishContext, publishAt } from './publish'
import type { PublishContext } from './publish'
import type { Account } from './sponsorships'

export interface HangOrnamentRequest {
  to: string
  message: OrnamentMessageKey
  anonymous: boolean
}

interface RestAccount {
  id: number
  login: string
  type: string
  avatar_url: string
}

/** A GitHub user or organisation, read with the signed-in user's token. */
export async function fetchRecipient(github: GitHubClient, login: string): Promise<Account> {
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

/** Hangs the signed-in user's one ornament for a recipient. An anonymous one becomes public after a random delay. */
export async function hangOrnament(
  db: Database,
  github: GitHubClient,
  secret: string,
  sender: Account,
  request: HangOrnamentRequest,
  context: PublishContext = defaultPublishContext,
): Promise<{ id: string }> {
  const recipient = await fetchRecipient(github, request.to)
  if (recipient.id === sender.id) {
    throw createError({ status: 422, message: 'Ornaments are for thanking someone else.' })
  }
  const sourceHash = await createSourceHash(secret, 'ornament', ornamentSourceKey(sender.id, recipient.id))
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
  }).onConflictDoNothing().returning({ id: gifts.id })
  if (inserted.length === 0) {
    const [existing] = await db.select({ id: gifts.id, publishAt: gifts.publishAt }).from(gifts).where(eq(gifts.sourceHash, sourceHash)).limit(1)
    const publicId = existing && existing.publishAt <= context.now() ? existing.id : null
    throw createError({ status: 409, message: `You have already hung an ornament for ${recipient.login}.`, data: { id: publicId } })
  }
  const withdrawn = await withdrawRefused(db, secret, [{ sourceHash, recipientId: recipient.id }])
  if (withdrawn.size > 0) {
    throw refuse(withdrawn.get(sourceHash)!)
  }
  await refreshRecipientHandles(db, github, [recipient], context.now())
  return { id }
}
