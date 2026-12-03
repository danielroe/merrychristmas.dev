import { createError } from 'nuxt/server'
import type { AccountRepo, RepoManifest } from '../../shared/utils/account/types'
import { isGitHubLogin, isGitHubRepoName } from '../../shared/utils/account/validation'
import type { GitHubClient } from './github'

/** Lockfiles in the order one is chosen when a repository has several. */
export const LOCKFILE_NAMES = ['pnpm-lock.yaml', 'bun.lock', 'yarn.lock', 'package-lock.json']
/** Larger files are not read through the API. Paste them instead. */
export const MAX_MANIFEST_BYTES = 4 * 1024 * 1024
/** The most public repositories a search returns. */
export const MAX_REPO_SEARCH_RESULTS = 20

interface RestRepo {
  name: string
  owner: { login: string }
  private: boolean
  pushed_at: string | null
}

/** The public repositories the signed-in user owns or works on, most recently pushed first. */
export async function listAccountRepos(github: GitHubClient): Promise<AccountRepo[]> {
  const response = await github.rest(['user', 'repos'], {
    query: { visibility: 'public', affiliation: 'owner,collaborator,organization_member', sort: 'pushed', per_page: 100 },
  })
  if (!response.ok) {
    throw createError({ status: 502, message: 'GitHub could not list your repositories.' })
  }
  const repos = await response.json() as RestRepo[]
  return repos
    .filter(repo => !repo.private && isGitHubLogin(repo.owner.login) && isGitHubRepoName(repo.name))
    .map(repo => ({ owner: repo.owner.login, name: repo.name, pushedAt: repo.pushed_at }))
}

interface RestSearchResults {
  items?: RestRepo[]
}

interface RestContent {
  name: string
  type: string
  size: number
}

/** Public repositories whose name matches `query`, found across GitHub. */
export async function searchPublicRepos(github: GitHubClient, query: string): Promise<AccountRepo[]> {
  const q = /^[\w.-]+\/[\w.-]+$/.test(query) ? `repo:${query}` : `${query} in:name`
  const response = await github.search(['repositories'], {
    query: { q: `${q} is:public`, per_page: MAX_REPO_SEARCH_RESULTS },
  })
  if (response.status === 422) {
    return []
  }
  if (!response.ok) {
    throw createError({ status: 502, message: 'GitHub could not search its repositories.' })
  }
  const body = await response.json() as RestSearchResults
  const seen = new Set<string>()
  return (body.items ?? [])
    .filter(repo => !repo.private && isGitHubLogin(repo.owner.login) && isGitHubRepoName(repo.name))
    .filter((repo) => {
      const fullName = `${repo.owner.login}/${repo.name}`.toLowerCase()
      if (seen.has(fullName)) {
        return false
      }
      seen.add(fullName)
      return true
    })
    .map(repo => ({ owner: repo.owner.login, name: repo.name, pushedAt: repo.pushed_at }))
}

/** Reads the lockfile and `package.json` at the root of a public repository. */
export async function readRepoManifests(github: GitHubClient, owner: string, name: string): Promise<RepoManifest[]> {
  const repoResponse = await github.rest(['repos', owner, name])
  const repo = repoResponse.ok ? await repoResponse.json() as RestRepo : null
  if (!repo || repo.private) {
    throw createError({ status: 404, message: 'That public repository was not found.' })
  }

  const listing = await github.rest(['repos', owner, name, 'contents'])
  if (!listing.ok) {
    throw createError({ status: 404, message: 'That repository has no files to read.' })
  }
  const files = (await listing.json() as RestContent[]).filter(file => file.type === 'file')
  const lockfile = LOCKFILE_NAMES.map(lock => files.find(file => file.name === lock)).find(Boolean)
  const packageJson = files.find(file => file.name === 'package.json')
  const wanted = [lockfile, packageJson].filter((file): file is RestContent => !!file)
  if (wanted.length === 0) {
    throw createError({ status: 404, message: 'That repository has no lockfile or package.json at its root.' })
  }
  if (wanted.some(file => file.size > MAX_MANIFEST_BYTES)) {
    throw createError({ status: 413, message: 'That lockfile is too large to read through GitHub. Paste it instead.' })
  }

  return await Promise.all(wanted.map(async (file) => {
    const response = await github.rest(['repos', owner, name, 'contents', file.name], { accept: 'application/vnd.github.raw+json' })
    if (!response.ok) {
      throw createError({ status: 502, message: `GitHub could not read ${file.name}.` })
    }
    return { name: file.name, content: await response.text() }
  }))
}
