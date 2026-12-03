import { GIFT_ID_PATTERN } from '../../types/gift'

const GITHUB_LOGIN_PATTERN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i
/**
 * A term GitHub's user search reads as part of a username: a letter or a digit first, because
 * GitHub reads a leading `-` as a negation, then single hyphens, and at most one at the end.
 */
const PERSON_SEARCH_TERM_PATTERN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d]))*-?$/i
const GITHUB_REPO_NAME_PATTERN = /^[\w.-]{1,100}$/
const PACKAGE_NAME_PATTERN = /^(?:@[a-z\d~-][\w.~-]*\/)?[a-z\d~-][\w.~-]*$/i
const MAX_PACKAGE_NAME_LENGTH = 214

/** The most presents `POST /api/account/presents` places in one request. */
export const MAX_PRESENTS_PER_REQUEST = 100

/** The most pages of the signed-in user's repositories that are loaded, 100 each, before the rest are found by searching. */
export const MAX_REPO_PAGES = 20

/** The longest term a username search reads. */
const MAX_PERSON_SEARCH_TERM_LENGTH = 39

export function isGitHubLogin(value: unknown): value is string {
  return typeof value === 'string' && GITHUB_LOGIN_PATTERN.test(value)
}

/** Whether a trimmed term, with any leading `@` dropped, is one a username search reads. */
export function isPersonSearchTerm(value: string): boolean {
  return value.length <= MAX_PERSON_SEARCH_TERM_LENGTH && (value === '' || PERSON_SEARCH_TERM_PATTERN.test(value))
}

export function isGitHubRepoName(value: unknown): value is string {
  return typeof value === 'string'
    && GITHUB_REPO_NAME_PATTERN.test(value)
    && value !== '.'
    && value !== '..'
}

export function isPackageName(value: unknown): value is string {
  return typeof value === 'string'
    && value.length <= MAX_PACKAGE_NAME_LENGTH
    && PACKAGE_NAME_PATTERN.test(value)
}

export function isGiftId(value: unknown): value is string {
  return typeof value === 'string' && GIFT_ID_PATTERN.test(value)
}
