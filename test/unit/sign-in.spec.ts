import { describe, expect, it } from 'vitest'
import { discoverSignInHref, signInHref, signInReturn } from '../../shared/utils/account/sign-in'

describe('sign-in return', () => {
  it('returns to the site\'s own pages and to gift pages', () => {
    for (const path of ['/', '/discover', '/gifts', '/me', '/privacy', '/gift/0123456789abcdef0123']) {
      expect(signInReturn(path)).toBe(path)
    }
  })

  it('returns to the example scan a sign-in started from', () => {
    expect(signInReturn('/discover?example=nuxt')).toBe('/discover?example=nuxt')
    expect(discoverSignInHref('nuxt')).toBe('/auth/github?return=%2Fdiscover%3Fexample%3Dnuxt')
    expect(discoverSignInHref(undefined)).toBe('/auth/github?return=%2Fdiscover')
    expect(discoverSignInHref('/discover?example=nuxt')).toBe('/auth/github?return=%2Fdiscover')
  })

  it('falls back to /me for anything else', () => {
    for (const path of [undefined, null, 42, ['/discover'], '', 'discover', '/discover/', '/Discover', '/discover?give=alice', '/discover?example=', '/discover?example=Nuxt', '/discover?example=nuxt&give=alice', '/discover?example=../nuxt', '/discover#x', '//evil.example', '/\\evil.example', '\\\\evil.example', 'https://evil.example/', '/%2Fevil.example', '%2Fdiscover', '/settings', '/gift/', '/gift/0123456789abcdef012', '/gift/0123456789ABCDEF0123', '/gift/0123456789abcdef0123/', '/gift/0123456789abcdef0123\n', '/gift/../me']) {
      expect(signInReturn(path), JSON.stringify(path)).toBe('/me')
    }
  })

  it('links to sign-in with the page to return to, if it has one', () => {
    expect(signInHref('/discover')).toBe('/auth/github?return=%2Fdiscover')
    expect(signInHref('/gift/0123456789abcdef0123')).toBe('/auth/github?return=%2Fgift%2F0123456789abcdef0123')
    expect(signInHref('/me')).toBe('/auth/github')
    expect(signInHref('/somewhere-else')).toBe('/auth/github')
  })
})
