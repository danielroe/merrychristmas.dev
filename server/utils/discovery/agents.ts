import type { RepoContributor } from '../../../shared/utils/discovery/types'

/**
 * Ordinary user accounts that are the commit identity of an AI coding agent or another automated
 * committer, keyed by GitHub account ID, so a renamed or recreated login cannot slip past.
 */
export const AGENT_ACCOUNTS: ReadonlyMap<number, string> = new Map([
  [81847, 'claude'],
  [175740463, 'openhands-agent'],
  [199161495, 'cursoragent'],
  [224641728, 'gemini-cli-robot'],
  [267193182, 'codex'],
])

export function isAgent(id: number): boolean {
  return AGENT_ACCOUNTS.has(id)
}

/**
 * A repository's contributors without AI agent accounts, with each remaining share of the commits
 * worked out again as if the agents' commits had never been counted.
 */
export function withoutAgents<T extends RepoContributor>(contributors: T[]): T[] {
  const agents = contributors.filter(c => isAgent(c.id))
  if (agents.length === 0) {
    return contributors
  }
  const people = contributors.filter(c => !isAgent(c.id))
  const sample = contributors.find(c => c.commitShare > 0)
  const total = sample ? Math.round(sample.commits / sample.commitShare) : 0
  const left = total - agents.reduce((sum, c) => sum + c.commits, 0)
  return people.map(c => ({ ...c, commitShare: left > 0 ? c.commits / left : 0 }))
}
