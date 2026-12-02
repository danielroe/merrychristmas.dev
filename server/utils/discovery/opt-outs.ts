import type { DiscoverEvent } from '../../../shared/utils/discovery/types'

/** The accounts that take no gifts, or `all` when they could not be read, so no ornament is offered to anyone. */
export type OptedOut = ReadonlySet<number> | 'all'

function refuses(optedOut: OptedOut, id: number | null): boolean {
  return optedOut === 'all' || (id !== null && optedOut.has(id))
}

/** The event with `acceptsGifts: false` on every contributor, named account and ranked person who takes no gifts. */
export function withOptOuts(event: DiscoverEvent, optedOut: OptedOut): DiscoverEvent {
  if (optedOut !== 'all' && optedOut.size === 0) {
    return event
  }
  switch (event.type) {
    case 'repo':
      return { type: 'repo', repo: { ...event.repo, contributors: event.repo.contributors.map(c => refuses(optedOut, c.id) ? { ...c, acceptsGifts: false as const } : c) } }
    case 'accounts':
      return { type: 'accounts', accounts: event.accounts.map(a => refuses(optedOut, a.id) ? { ...a, acceptsGifts: false as const } : a) }
    case 'ranked':
      return { type: 'ranked', ranking: { ...event.ranking, people: event.ranking.people.map(p => refuses(optedOut, p.id) ? { ...p, acceptsGifts: false as const } : p) } }
    default:
      return event
  }
}
