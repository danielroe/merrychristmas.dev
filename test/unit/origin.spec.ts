import { describe, expect, it } from 'vitest'
import { isSameOriginRequest } from '../../server/utils/origin'

const SITE = 'https://merrychristmas.dev'

describe('isSameOriginRequest', () => {
  it.each([
    [{ 'sec-fetch-site': 'same-origin' }, true],
    [{ 'sec-fetch-site': 'same-site' }, false],
    [{ 'sec-fetch-site': 'cross-site', 'origin': SITE }, false],
    [{ origin: SITE }, true],
    [{ origin: 'http://merrychristmas.dev' }, false],
    [{ origin: 'https://merrychristmas.dev:8443' }, false],
    [{ origin: 'https://evil.example' }, false],
    [{ origin: 'null' }, false],
    [{}, false],
  ])('%j is same-origin: %s', (headers, expected) => {
    expect(isSameOriginRequest(new Headers(headers), SITE)).toBe(expected)
  })
})
