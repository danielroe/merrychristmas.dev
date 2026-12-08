import { describe, expect, it } from 'vitest'
import { formatTreeHeight, heightUnit, preferredLocale } from '../../shared/utils/art/units'

describe('tree height units', () => {
  it('uses feet in the United States, Liberia and Myanmar', () => {
    for (const locale of ['en-US', 'es-US', 'en-LR', 'my-MM', 'en-us']) expect(heightUnit(locale), locale).toBe('foot')
  })

  it('uses metres everywhere else and when the locale is unknown', () => {
    for (const locale of ['en-GB', 'de-DE', 'fr-CA', 'en', 'my', 'ja-JP', '', 'not a locale', undefined]) {
      expect(heightUnit(locale), String(locale)).toBe('meter')
    }
  })

  it('picks the unit from the locale but always writes English numbers', () => {
    expect(formatTreeHeight(34.6, 'en-GB')).toBe('34.6 m')
    expect(formatTreeHeight(34.6, 'de-DE')).toBe('34.6 m')
    expect(formatTreeHeight(34.6, 'en-US')).toBe('113.5 ft')
    expect(formatTreeHeight(1.2, undefined)).toBe('1.2 m')
    expect(formatTreeHeight(1.2, 'not a locale')).toBe('1.2 m')
  })

  it('picks the most preferred valid locale from Accept-Language', () => {
    expect(preferredLocale('en-US,en;q=0.9')).toBe('en-US')
    expect(preferredLocale('fr-CH, fr;q=0.9, en-US;q=0.95, *;q=0.5')).toBe('fr-CH')
    expect(preferredLocale('de;q=0.5, en-GB;q=0.8')).toBe('en-GB')
    expect(preferredLocale('*')).toBeUndefined()
    expect(preferredLocale('')).toBeUndefined()
    expect(preferredLocale(undefined)).toBeUndefined()
    expect(preferredLocale('xx_invalid!!, en-LR;q=0.3')).toBe('en-LR')
  })
})
