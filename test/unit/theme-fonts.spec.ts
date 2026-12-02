import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { themeCss } from '../../shared/utils/art/renderer'
import { siteTheme } from '../../shared/utils/art/style'

describe('the theme\'s fonts', () => {
  it('are set by the font stylesheet exactly as the theme gives them, and nowhere else', () => {
    const css = readFileSync(new URL('../../app/assets/css/fonts.css', import.meta.url), 'utf8')
    const set = Object.fromEntries([...css.matchAll(/--font-([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value!.trim()]))
    expect(set).toEqual(siteTheme.fonts)
    expect(themeCss(siteTheme)).not.toContain('--font-')
  })
})
