import { GIFT_ID_PATTERN } from '../../types/gift'

const GITHUB_LOGIN_PATTERN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i
const GITHUB_REPO_NAME_PATTERN = /^[\w.-]{1,100}$/
const PACKAGE_NAME_PATTERN = /^(?:@[a-z\d~-][\w.~-]*\/)?[a-z\d~-][\w.~-]*$/i
const MAX_PACKAGE_NAME_LENGTH = 214

/** The most presents `POST /api/account/presents` places in one request. */
export const MAX_PRESENTS_PER_REQUEST = 100

/** The most pages of the signed-in user's repositories that are loaded, 100 each, before the rest are found by searching. */
export const MAX_REPO_PAGES = 20

export function isGitHubLogin(value: unknown): value is string {
  return typeof value === 'string' && GITHUB_LOGIN_PATTERN.test(value)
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
