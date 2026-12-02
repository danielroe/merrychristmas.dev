import { isGitHubLogin, isGitHubRepoName } from '../../../shared/utils/account/validation'

export interface GitHubRepoRef {
  owner: string
  name: string
}

/** Lowercased `owner/name`, as repositories are cached. */
export function repoKey(repo: GitHubRepoRef): string {
  return `${repo.owner}/${repo.name}`.toLowerCase()
}

function validRef(owner: string | undefined, name: string | undefined): GitHubRepoRef | null {
  const repoName = name?.replace(/\.git$/, '')
  return isGitHubLogin(owner) && isGitHubRepoName(repoName) ? { owner, name: repoName } : null
}

/**
 * The GitHub repository a package's `repository` field points at, or `null` when it is missing
 * or hosted elsewhere. Accepts the forms npm accepts: `owner/name`, `github:owner/name`, and git,
 * SSH or HTTPS URLs, with or without a `directory`.
 */
export function parseGitHubRepository(repository: unknown): GitHubRepoRef | null {
  const raw = typeof repository === 'string'
    ? repository
    : typeof repository === 'object' && repository !== null && typeof (repository as { url?: unknown }).url === 'string'
      ? (repository as { url: string }).url
      : null
  if (!raw) {
    return null
  }
  const value = raw.trim()

  const shorthand = /^(?:github:)?([^/:@\s]+)\/([^/:#\s]+)$/.exec(value)
  if (shorthand) {
    return validRef(shorthand[1], shorthand[2])
  }

  const scp = /^(?:[\w.-]+@)?github\.com:([^/]+)\/([^/#\s]+)$/.exec(value)
  if (scp) {
    return validRef(scp[1], scp[2])
  }

  let url: URL
  try {
    url = new URL(value.replace(/^git\+/, ''))
  }
  catch {
    return null
  }
  if (url.hostname !== 'github.com' && url.hostname !== 'www.github.com') {
    return null
  }
  const [owner, name] = url.pathname.split('/').filter(Boolean)
  return validRef(owner, name)
}
