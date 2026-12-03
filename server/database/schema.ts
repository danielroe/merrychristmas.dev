import { sql } from 'drizzle-orm'
import { bigint, boolean, check, index, integer, jsonb, pgTable, primaryKey, real, text, timestamp } from 'drizzle-orm/pg-core'
import type { Ecosystem } from '../../shared/utils/discovery/ecosystems'
import type { FundingLink, RepoStatus } from '../../shared/utils/discovery/types'
import type { CachedContributor } from '../utils/discovery/contributors'

export const gifts = pgTable('gifts', {
  id: text().primaryKey(),
  seq: bigint({ mode: 'number' }).generatedAlwaysAsIdentity().notNull().unique(),
  kind: text({ enum: ['present', 'ornament'] }).notNull(),
  senderId: bigint({ mode: 'number' }).notNull(),
  senderLogin: text().notNull(),
  senderType: text({ enum: ['User', 'Organization'] }).notNull(),
  senderAvatarUrl: text().notNull(),
  recipientId: bigint({ mode: 'number' }).notNull(),
  recipientLogin: text().notNull(),
  recipientType: text({ enum: ['User', 'Organization'] }).notNull(),
  recipientAvatarUrl: text().notNull(),
  anonymous: boolean().notNull(),
  /** Mixed into an anonymous gift's ID, drawn afresh each time it becomes anonymous. Null while open. */
  anonymousNonce: text(),
  lockedAnonymous: boolean().notNull().default(false),
  sinceYear: integer(),
  isNew: boolean().notNull().default(false),
  message: text(),
  /** An open ornament's message of its sender's own, shown in place of `message` unless it is hidden. */
  customMessage: text(),
  /** How sure the decision model was that `customMessage` is kind, from 0 to 1. */
  customMessageScore: real(),
  /** Hidden by an admin, so `message` shows instead. */
  customMessageHidden: boolean().notNull().default(false),
  placedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  /** A keyed hash of kind and source key: one gift per sponsorship, or per sender and recipient, in either mode. */
  sourceHash: text().notNull().unique(),
  /** The gift is not public before this time. */
  publishAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, table => [
  index('gifts_sender_idx').on(table.senderId),
  index('gifts_sender_open_idx').on(table.senderId, table.id).where(sql`${table.kind} = 'present' and not ${table.anonymous}`),
  index('gifts_publish_at_idx').on(table.publishAt),
  check('gifts_kind_fields', sql`(${table.kind} = 'present' and ${table.sinceYear} is not null and ${table.message} is null) or (${table.kind} = 'ornament' and ${table.message} is not null and ${table.sinceYear} is null)`),
  check('gifts_locked_anonymous', sql`not ${table.lockedAnonymous} or ${table.anonymous}`),
  check('gifts_anonymous_nonce', sql`${table.anonymousNonce} is null or ${table.anonymous}`),
  check('gifts_custom_message', sql`${table.customMessage} is null or (${table.kind} = 'ornament' and not ${table.anonymous} and ${table.customMessageScore} is not null)`),
  check('gifts_party_types', sql`${table.senderType} in ('User', 'Organization') and ${table.recipientType} in ('User', 'Organization')`),
])

/**
 * Gifts their recipient removed, so the same sender cannot place them again in either mode. Keyed
 * by a hash of the gift's source hash. An ornament also keeps a keyed hash of its sender and the
 * recipient's login, so its sender can be told it was removed.
 */
export const declinedSources = pgTable('declined_sources', {
  hash: text().primaryKey(),
  kind: text({ enum: ['present', 'ornament'] }).notNull(),
  /** A keyed hash of the sender's GitHub account ID. */
  senderHash: text().notNull(),
  /** The recipient's login, kept for ornaments only. */
  recipientLogin: text(),
}, table => [
  index('declined_sources_sender_idx').on(table.senderHash),
])

/**
 * The login a sender last recorded, by placing a present that is not anonymous or making one public,
 * and the account that holds it. A sender's presents page resolves its login here, so a public,
 * signed-out request needs no GitHub call, and a login another account has taken since goes to the
 * account that holds it now.
 */
export const senderLogins = pgTable('sender_logins', {
  /** Lowercased login. */
  login: text().primaryKey(),
  /** GitHub account ID, as `gifts.sender_id`. */
  accountId: bigint({ mode: 'number' }).notNull(),
  /** The login as GitHub writes it. */
  displayLogin: text().notNull(),
  avatarUrl: text().notNull(),
  type: text({ enum: ['User', 'Organization'] }).notNull(),
  confirmedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, table => [
  index('sender_logins_account_idx').on(table.accountId),
  check('sender_logins_type', sql`${table.type} in ('User', 'Organization')`),
])

/** Accounts that refuse every gift. */
export const giftOptOuts = pgTable('gift_opt_outs', {
  /** GitHub account ID. */
  accountId: bigint({ mode: 'number' }).primaryKey(),
})

/** Accounts an admin barred from writing messages of their own. */
export const customMessageBans = pgTable('custom_message_bans', {
  /** GitHub account ID. */
  accountId: bigint({ mode: 'number' }).primaryKey(),
  bannedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** How many messages of their own each account wrote that the decision model refused. The messages are not kept. */
export const customMessageRefusals = pgTable('custom_message_refusals', {
  /** GitHub account ID. */
  accountId: bigint({ mode: 'number' }).primaryKey(),
  /** The account's login at its latest refusal. */
  login: text().notNull(),
  count: integer().notNull().default(0),
  lastRefusedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** A recipient's Bluesky and X handles, from their public GitHub profile, for mentions in share drafts. */
export const recipientHandles = pgTable('recipient_handles', {
  /** GitHub account ID. */
  accountId: bigint({ mode: 'number' }).primaryKey(),
  /** A Bluesky handle, a domain name without the leading `@`. */
  bluesky: text(),
  /** An X handle without the leading `@`. */
  x: text(),
  /** Whether the account has a GitHub Sponsors listing, or null when not yet known. */
  sponsorsListing: boolean(),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/**
 * Sponsorships already added to the totals, as a keyed hash of each sponsorship that is unrelated
 * to its gift's source hash. Kept after a gift is removed, so placing it again does not count twice.
 */
export const countedSponsorships = pgTable('counted_sponsorships', {
  hash: text().primaryKey(),
})

/** Running totals of what was pledged when sponsorships were placed. The only place an amount is kept. */
export const sponsorshipTotals = pgTable('sponsorship_totals', {
  /** `all` or `christmas` (new this Christmas), then `monthly` or `one-time`, as `all:monthly`. */
  bucket: text().primaryKey(),
  count: bigint({ mode: 'number' }).notNull().default(0),
  /** The sum of the amounts GitHub reported, in US cents. */
  cents: bigint({ mode: 'number' }).notNull().default(0),
  /** Sponsorships counted without an amount, because GitHub reported no readable tier. */
  unpriced: bigint({ mode: 'number' }).notNull().default(0),
})

export const packageRepos = pgTable('package_repos', {
  /** The package URL type, such as `npm` or `pypi`. */
  ecosystem: text().$type<Ecosystem>().notNull().default('npm'),
  name: text().notNull(),
  /** Lowercased `owner/name`, or null when the package has no GitHub repository. */
  repo: text(),
  /** The registry has no such package. Shared for a day only. */
  missing: boolean().notNull().default(false),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
}, table => [
  primaryKey({ columns: [table.ecosystem, table.name] }),
])

export const repoAliases = pgTable('repo_aliases', {
  /** Lowercased `owner/name`, as a package's `repository` field names it. */
  declared: text().primaryKey(),
  /** Lowercased `nameWithOwner` GitHub resolves it to, or null when it is missing or private. */
  canonical: text(),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

export const repoCache = pgTable('repo_cache', {
  /** Lowercased `nameWithOwner`, as GitHub reports it. */
  repo: text().primaryKey(),
  canonicalName: text(),
  /** The links in the repository's own `.github/FUNDING.yml`, or null when it has none, so its owner's apply. */
  funding: jsonb().$type<FundingLink[]>(),
  fundingFetchedAt: timestamp({ withTimezone: true }),
  status: text().$type<RepoStatus>(),
  contributors: jsonb().$type<CachedContributor[]>(),
  contributorsTruncated: boolean().notNull().default(false),
  contributorsFetchedAt: timestamp({ withTimezone: true }),
})

export const ownerFunding = pgTable('owner_funding', {
  /** Lowercased login of the account whose `.github` repository holds the default `FUNDING.yml`. */
  owner: text().primaryKey(),
  /** The links it gives, or null when the account has no default `FUNDING.yml`. */
  funding: jsonb().$type<FundingLink[]>(),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

export const sponsorProfiles = pgTable('sponsor_profiles', {
  accountId: bigint({ mode: 'number' }).primaryKey(),
  hasSponsorsListing: boolean().notNull(),
  sponsorsCount: integer(),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

export const namedAccounts = pgTable('named_accounts', {
  /** Lowercased login, as a funding link names it. */
  login: text().primaryKey(),
  /** Null when no user or organisation has the login. */
  accountId: bigint({ mode: 'number' }),
  displayLogin: text(),
  type: text({ enum: ['User', 'Organization'] }),
  avatarUrl: text(),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** Server-only. Whether an account looks automated, from `@unveil/identity`. */
export const accountIdentities = pgTable('account_identities', {
  /** Lowercased login. */
  login: text().primaryKey(),
  label: text({ enum: ['organic', 'mixed', 'automation', 'insufficient-data'] }).notNull(),
  fetchedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
})

/** A running dependency scan, as one account's entry in `discover_gate.scans`. */
export interface RunningScan {
  /** The scan's random ID. A newer scan from the same account replaces it. */
  scan: string
  /** Milliseconds since the epoch after which the scan no longer counts. */
  expiresAt: number
}

/**
 * The one row that says which dependency scans are running, keyed by GitHub account ID. Every
 * change is one update of this row, so taking a slot cannot race past either limit.
 */
export const discoverGate = pgTable('discover_gate', {
  id: integer().primaryKey(),
  scans: jsonb().$type<Record<string, RunningScan>>().notNull().default({}),
}, table => [
  check('discover_gate_one_row', sql`${table.id} = 1`),
])

export const rateLimits = pgTable('rate_limits', {
  key: text().primaryKey(),
  windowStart: timestamp({ withTimezone: true }).notNull(),
  count: integer().notNull(),
})
