import type { TreeStats } from '../../types/gift'
import { treeHeightMetres, treeLayout } from './layout'
import type { StatIcon } from './renderer'
import { DEFAULT_LOCALE, formatTreeHeight } from './units'

export interface StatRow {
  icon: StatIcon
  /** The number, formatted, or an ellipsis while the stats are loading. */
  value: string
  /** What the number counts, in the singular or plural to match it. */
  label: string
}

/**
 * The tree's four stats as the stats panel and the terminal tree word them,
 * in their order: new sponsorships this Christmas, sponsorships in all,
 * thank-yous and the tree's height.
 */
export function statRows(stats: TreeStats | null | undefined, heightLocale: string | undefined, numberLocale = heightLocale ?? DEFAULT_LOCALE): StatRow[] {
  const format = new Intl.NumberFormat(numberLocale)
  const plural = new Intl.PluralRules(numberLocale)
  const count = (icon: StatIcon, n: number | undefined, one: string, other: string): StatRow => ({
    icon,
    value: n === undefined ? '…' : format.format(n),
    label: n !== undefined && plural.select(n) === 'one' ? one : other,
  })
  const height = stats ? formatTreeHeight(treeHeightMetres(treeLayout(stats.presents, stats.ornaments)), heightLocale) : '…'
  return [
    count('light', stats?.newThisChristmas, 'new sponsorship this Christmas', 'new sponsorships this Christmas'),
    count('present', stats?.presents, 'sponsorship in all', 'sponsorships in all'),
    count('ornament', stats?.ornaments, 'thank-you', 'thank-yous'),
    { icon: 'tree', value: height, label: 'tall' },
  ]
}
