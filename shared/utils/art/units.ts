type HeightUnit = 'foot' | 'meter'

/** Regions that customarily measure height in feet. */
const FEET_REGIONS = new Set(['US', 'LR', 'MM'])

/** Fallback when the visitor's locale is unknown or invalid. */
export const DEFAULT_LOCALE = 'en-GB'

function canonical(locale: string | undefined): Intl.Locale | undefined {
  if (!locale) return undefined
  try {
    return new Intl.Locale(locale)
  }
  catch {
    return undefined
  }
}

/** Feet for locales whose region uses them, metres for every other or unknown locale. */
export function heightUnit(locale: string | undefined): HeightUnit {
  const region = canonical(locale)?.region
  return region && FEET_REGIONS.has(region) ? 'foot' : 'meter'
}

/** The visitor's most preferred valid locale from an `Accept-Language` header. */
export function preferredLocale(header: string | null | undefined): string | undefined {
  if (!header) return undefined
  const ranked = header.split(',')
    .map((part, index) => {
      const [tag = '', ...params] = part.trim().split(';')
      const q = params.map(p => p.trim()).find(p => p.startsWith('q='))
      return { tag: tag.trim(), q: q ? Number(q.slice(2)) : 1, index }
    })
    .filter(entry => entry.tag && entry.tag !== '*' && entry.q > 0 && canonical(entry.tag))
    .sort((a, b) => b.q - a.q || a.index - b.index)
  return ranked[0] ? canonical(ranked[0].tag)!.toString() : undefined
}

/**
 * A tree height, given in metres, in the unit of a locale. The number itself
 * is always written the English way, like every other number on the site.
 */
export function formatTreeHeight(metres: number, locale: string | undefined): string {
  const unit = heightUnit(locale)
  const value = unit === 'foot' ? metres / 0.3048 : metres
  return new Intl.NumberFormat(DEFAULT_LOCALE, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)
}
