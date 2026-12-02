import { describe, expect, it } from 'vitest'
import { avatarSources } from '../../shared/utils/avatar'

describe('avatar sources', () => {
  it('asks GitHub for twice and three times the shown size, keeping the URL\'s own parameters', () => {
    expect(avatarSources('https://avatars.githubusercontent.com/u/28706372?u=abc&v=4', 20)).toEqual({
      src: 'https://avatars.githubusercontent.com/u/28706372?u=abc&v=4&s=40',
      srcset: 'https://avatars.githubusercontent.com/u/28706372?u=abc&v=4&s=40 2x, https://avatars.githubusercontent.com/u/28706372?u=abc&v=4&s=60 3x',
    })
  })

  it('replaces a size the URL already asks for', () => {
    expect(avatarSources('https://avatars.githubusercontent.com/u/1?v=4&s=460', 24).src).toBe('https://avatars.githubusercontent.com/u/1?v=4&s=48')
  })

  it('leaves other URLs as they are', () => {
    for (const url of ['/_fixtures/avatars/mitten.svg', 'http://avatars.githubusercontent.com/u/1', 'https://example.com/u/1?v=4', 'not a url']) {
      expect(avatarSources(url, 20)).toEqual({ src: url })
    }
  })
})
