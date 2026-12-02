// First guesses, to be tuned once real scans are in.

/** A contributor is listed for a repository with at least this share of its commits... */
export const LISTED_MIN_SHARE = 0.05
/** ...or commits in at least this many separate weeks. */
export const LISTED_MIN_ACTIVE_WEEKS = 2
/** Commits in this many separate weeks count as fully sustained. */
export const SUSTAINED_WEEKS = 12
export const SHARE_WEIGHT = 0.5
export const SUSTAINED_WEIGHT = 0.5
/** Contributions to direct dependencies count this many times over. */
export const DIRECT_MULTIPLIER = 2
/** People with fewer sponsors than this get a boost. */
export const FEW_SPONSORS = 10
export const FEW_SPONSORS_BOOST = 1.5
/** Accounts a project's funding configuration names get this much extra weight, then a boost. */
export const NAMED_BONUS_WEIGHT = 0.25
export const NAMED_BOOST = 1.5
/** Each listed repository after the first adds this much to a person's weight, up to the cap. */
export const BREADTH_BOOST = 0.1
export const MAX_BREADTH_BOOST = 1
/** At most this many accounts are checked for automation per scan. */
export const IDENTITY_CHECK_LIMIT = 100

export interface ContributionStats {
  /** Weeks in the last 52 with at least one commit. */
  activeWeeks: number
  /** The contributor's commits over all non-bot commits in the repository, in the last 52 weeks. */
  commitShare: number
}

export function contributionWeight({ activeWeeks, commitShare }: ContributionStats): number {
  return SHARE_WEIGHT * commitShare + SUSTAINED_WEIGHT * Math.min(1, activeWeeks / SUSTAINED_WEEKS)
}

export function isListedContribution({ activeWeeks, commitShare }: ContributionStats): boolean {
  return commitShare >= LISTED_MIN_SHARE || activeWeeks >= LISTED_MIN_ACTIVE_WEEKS
}
