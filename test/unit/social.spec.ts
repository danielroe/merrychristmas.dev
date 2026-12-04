import { describe, expect, it } from 'vitest'
import type { Gift } from '../../shared/types/gift'
import { GREETING_EMOJI, greetingEmoji, presentsDraft, presentsShareLink, recipientShareDraft, recipientShareLink, resultDraft, resultShareLink, shareDraft, shareLink } from '../../shared/utils/share'
import { blueskyHandleFromUrl, handlesFromProfile, isBlueskyHandle, isXHandle, xHandleFromUrl } from '../../shared/utils/social'

describe('handles', () => {
  it.each(['a', 'jack', 'Daniel_Roe', '_', '123456789012345'])('accepts the X handle %j', (handle) => {
    expect(isXHandle(handle)).toBe(true)
  })

  it.each([
    '', '1234567890123456', '@jack', 'jack ', 'ja ck', 'jack.dev', 'jack-roe', 'jäck', 'jack\n', 'jack%20', '<script>', 'jack?x=1', 'jack/', 'ｊａｃｋ', 42, null, undefined, ['jack'],
  ])('refuses the X handle %j', (handle) => {
    expect(isXHandle(handle)).toBe(false)
  })

  it.each(['danielroe.dev', 'alice.bsky.social', 'xn--bcher-kva.example.com', 'a.co', 'my-handle.bsky.social', '1password.com'])('accepts the Bluesky handle %j', (handle) => {
    expect(isBlueskyHandle(handle)).toBe(true)
  })

  it.each([
    '', 'localhost', 'alice', 'Alice.bsky.social', '@alice.bsky.social', 'alice..bsky.social', '.alice.bsky.social', 'alice.bsky.social.',
    '-alice.bsky.social', 'alice-.bsky.social', 'alice.123', 'alice.local', 'alice.onion', 'alice.example', 'did:plc:ewvi7nxzyoun6zhxrhs64oiz',
    'alice.bsky.social/evil', 'alice.bsky.social?x', 'al ice.bsky.social', 'alice_.bsky.social', 'bücher.example.com', `${'a'.repeat(64)}.com`,
    `${'a.'.repeat(127)}com`, 'alice.bsky.social\n', 'javascript:alert(1)', 42, null,
  ])('refuses the Bluesky handle %j', (handle) => {
    expect(isBlueskyHandle(handle)).toBe(false)
  })

  it.each([
    ['https://bsky.app/profile/alice.bsky.social', 'alice.bsky.social'],
    ['https://bsky.app/profile/Alice.Bsky.Social', 'alice.bsky.social'],
    ['https://bsky.app/profile/did:plc:ewvi7nxzyoun6zhxrhs64oiz', null],
    ['https://bsky.app/profile/alice.bsky.social/post/3k', null],
    ['https://bsky.app/profile/alice.bsky.social?ref=x', null],
    ['http://bsky.app/profile/alice.bsky.social', null],
    ['https://evil.example/profile/alice.bsky.social', null],
    ['https://bsky.app.evil.example/profile/alice.bsky.social', null],
    ['https://user@bsky.app/profile/alice.bsky.social', null],
    ['https://bsky.app/profile/alice%2Ebsky.social', 'alice.bsky.social'],
    ['https://bsky.app/profile/alice.bsky.social%2Fevil', null],
    ['not a url', null],
  ])('reads %s as the Bluesky handle %j', (url, handle) => {
    expect(blueskyHandleFromUrl(url)).toBe(handle)
  })

  it.each([
    ['https://x.com/jack', 'jack'],
    ['https://twitter.com/jack', 'jack'],
    ['https://www.twitter.com/jack/', 'jack'],
    ['https://x.com/jack/status/1', null],
    ['https://x.com/intent/post?text=hi', null],
    ['https://x.com/@jack', null],
    ['https://evil.example/jack', null],
    ['https://x.com/jack#top', null],
  ])('reads %s as the X handle %j', (url, handle) => {
    expect(xHandleFromUrl(url)).toBe(handle)
  })

  it('takes the handles from a profile, preferring twitterUsername for X, and drops anything invalid', () => {
    expect(handlesFromProfile({
      twitterUsername: 'jack',
      socialAccounts: { nodes: [
        { provider: 'TWITTER', url: 'https://x.com/someone_else' },
        { provider: 'GENERIC', url: 'https://bsky.app/profile/generic.bsky.social' },
        { provider: 'BLUESKY', url: 'https://bsky.app/profile/did:plc:abc' },
        { provider: 'BLUESKY', url: 'https://bsky.app/profile/jack.bsky.social' },
      ] },
    })).toEqual({ bluesky: 'jack.bsky.social', x: 'jack' })
    expect(handlesFromProfile({ twitterUsername: '@jack' })).toEqual({ bluesky: null, x: 'jack' })
    expect(handlesFromProfile({ twitterUsername: 'two words', socialAccounts: { nodes: [{ provider: 'TWITTER', url: 'https://twitter.com/two_x' }] } })).toEqual({ bluesky: null, x: 'two_x' })
    expect(handlesFromProfile({ twitterUsername: null, socialAccounts: null })).toEqual({ bluesky: null, x: null })
    expect(handlesFromProfile({ socialAccounts: { nodes: [null, 'x', { provider: 'BLUESKY' }, { provider: 'BLUESKY', url: 5 }] } })).toEqual({ bluesky: null, x: null })
  })
})

describe('share drafts', () => {
  const URL = 'https://merrychristmas.dev/gift/0123456789abcdef0123'
  const to = { login: 'icicle-css', type: 'User' as const, avatarUrl: '' }
  const from = { login: 'daniel', type: 'User' as const, avatarUrl: '', bluesky: 'danielroe.dev', x: 'danielcroe' }
  const present: Gift = { id: '0123456789abcdef0123', kind: 'present', placedAt: '', anonymous: false, to, from, since: 2019, isNew: false }
  const ornament: Gift = { id: '0123456789abcdef0123', kind: 'ornament', placedAt: '', anonymous: false, to, from, message: 'thanks' }
  const handles = { bluesky: 'icicle.dev', x: 'icicle_css' }

  const presentEmoji = greetingEmoji(present)
  const ornamentEmoji = greetingEmoji(ornament)

  it('chooses the greeting\'s emoji from the gift\'s ID: the same for one gift, varied across gifts, and Santa\'s for an anonymous one', () => {
    expect([presentEmoji, ornamentEmoji]).toEqual(['🌟', '🎄'])
    expect(greetingEmoji({ ...present })).toBe(presentEmoji)
    const seen = new Set(Array.from({ length: 200 }, (_, i) => greetingEmoji({ ...present, id: i.toString(16).padStart(20, '0') })))
    expect([...seen].sort()).toEqual([...GREETING_EMOJI].sort())
    expect(greetingEmoji({ id: present.id, kind: 'present', placedAt: '', anonymous: true, to })).toBe('🎅')
    expect(GREETING_EMOJI).toEqual(['🎄', '🎁', '🌟', '❄️', '⛄', '🔔', '🦌', '🕯️'])
  })

  it('greets the recipient by login and mentions nobody without handles', () => {
    for (const platform of ['bluesky', 'x'] as const) {
      expect(shareDraft(present, platform, URL)).toBe(`Merry Christmas icicle-css! ${presentEmoji}\n\n${URL}`)
      expect(shareDraft(ornament, platform, URL)).toBe(`Merry Christmas icicle-css! ${ornamentEmoji}\n\n${URL}`)
    }
  })

  it('mentions the recipient on each platform by their handle there', () => {
    const mentioned = { ...present, to: { ...to, ...handles } }
    expect(shareDraft(mentioned, 'bluesky', URL)).toBe(`Merry Christmas @icicle.dev! ${presentEmoji}\n\n${URL}`)
    expect(shareDraft(mentioned, 'x', URL)).toBe(`Merry Christmas @icicle_css! ${presentEmoji}\n\n${URL}`)
    const onlyBluesky = { ...ornament, to: { ...to, bluesky: 'icicle.dev' } }
    expect(shareDraft(onlyBluesky, 'bluesky', URL)).toBe(`Merry Christmas @icicle.dev! ${ornamentEmoji}\n\n${URL}`)
    expect(shareDraft(onlyBluesky, 'x', URL)).toBe(`Merry Christmas icicle-css! ${ornamentEmoji}\n\n${URL}`)
  })

  it('never mentions a handle that is not valid, even if one reaches the browser', () => {
    const hostile = { ...present, to: { ...to, bluesky: 'evil.example/@x https://evil.example', x: 'a b @c' } }
    expect(shareDraft(hostile, 'bluesky', URL)).toBe(`Merry Christmas icicle-css! ${presentEmoji}\n\n${URL}`)
    expect(shareDraft(hostile, 'x', URL)).toBe(`Merry Christmas icicle-css! ${presentEmoji}\n\n${URL}`)
  })

  it('never names or mentions the sender', () => {
    for (const gift of [present, ornament, { ...present, to: { ...to, ...handles } }]) {
      for (const platform of ['bluesky', 'x'] as const) {
        const draft = shareDraft(gift, platform, URL)
        expect(draft).not.toMatch(/daniel/)
      }
    }
  })

  it('greets the recipient of a gift from Santa with Santa, and names and mentions only the recipient', () => {
    const present: Gift = { id: '0123456789abcdef0123', kind: 'present', placedAt: '', anonymous: true, to: { ...to, ...handles } }
    const ornament: Gift = { id: '0123456789abcdef0123', kind: 'ornament', placedAt: '', anonymous: true, to, message: 'thanks' }
    expect(shareDraft(present, 'bluesky', URL)).toBe(`Merry Christmas @icicle.dev! 🎅\n\n${URL}`)
    expect(shareDraft(present, 'x', URL)).toBe(`Merry Christmas @icicle_css! 🎅\n\n${URL}`)
    expect(shareDraft(ornament, 'bluesky', URL)).toBe(`Merry Christmas icicle-css! 🎅\n\n${URL}`)
    expect(shareDraft(ornament, 'x', URL)).toBe(`Merry Christmas icicle-css! 🎅\n\n${URL}`)
    for (const gift of [present, ornament]) {
      expect(shareDraft({ ...gift, from } as unknown as Gift, 'bluesky', URL)).not.toMatch(/daniel/)
    }
  })

  it('puts the page on its own line after a blank line, as the only link, with no domain in the text', () => {
    for (const platform of ['bluesky', 'x'] as const) {
      const draft = shareDraft({ ...present, to: { ...to, ...handles } }, platform, URL)
      const [sentence, blank, link, ...rest] = draft.split('\n')
      expect([blank, link, rest]).toEqual(['', URL, []])
      expect(sentence).not.toMatch(/https?:|merrychristmas/i)
    }
  })

  it('prefills the compose links with the draft alone', () => {
    const bluesky = new globalThis.URL(shareLink(present, 'bluesky', URL))
    expect(`${bluesky.origin}${bluesky.pathname}`).toBe('https://bsky.app/intent/compose')
    expect(bluesky.searchParams.get('text')).toBe(shareDraft(present, 'bluesky', URL))
    const x = new globalThis.URL(shareLink(present, 'x', URL))
    expect(`${x.origin}${x.pathname}`).toBe('https://x.com/intent/post')
    expect([...x.searchParams.keys()]).toEqual(['text'])
    expect(x.searchParams.get('text')).toBe(shareDraft(present, 'x', URL))
  })

  it('encodes every emoji in the compose links as UTF-8, variation selectors included', () => {
    const gifts = new Map<string, Gift>([['🎅', { ...present, anonymous: true } as Gift]])
    for (let i = 0; gifts.size <= GREETING_EMOJI.length; i++) {
      const gift = { ...present, id: i.toString(16).padStart(20, '0') }
      if (!gifts.has(greetingEmoji(gift))) gifts.set(greetingEmoji(gift), gift)
    }
    for (const [emoji, gift] of gifts) {
      const utf8 = [...new TextEncoder().encode(emoji)].map(byte => `%${byte.toString(16).toUpperCase().padStart(2, '0')}`).join('')
      for (const platform of ['bluesky', 'x'] as const) {
        const link = shareLink(gift, platform, URL)
        expect(link, emoji).toContain(`!%20${utf8}%0A%0A`)
        expect(new globalThis.URL(link).searchParams.get('text')).toBe(shareDraft(gift, platform, URL))
      }
    }
    expect(gifts.has('❄️') && [...new TextEncoder().encode('❄️')].length).toBe(6)
    expect(gifts.has('🕯️') && [...new TextEncoder().encode('🕯️')].length).toBe(7)
  })
})

describe('presents share drafts', () => {
  const URL = 'https://merrychristmas.dev/from/daniel'
  const sender = { login: 'daniel', type: 'User' as const, avatarUrl: '', bluesky: 'danielroe.dev', x: 'danielcroe' }

  it('names the sender and the number of presents, then the page, and mentions nobody', () => {
    expect(presentsDraft(sender, 12, URL)).toBe(`daniel has put 12 presents under the tree for the people behind open source. 🎁\n\n${URL}`)
    expect(presentsDraft(sender, 1, URL)).toBe(`daniel has put 1 present under the tree for the people behind open source. 🎁\n\n${URL}`)
    expect(presentsDraft(sender, 12, URL)).not.toContain('@')
  })

  it('counts ornaments after the presents, and says they were hung when there are only ornaments', () => {
    expect(presentsDraft(sender, 3, URL, 2)).toBe(`daniel has put 3 presents and 2 ornaments under the tree for the people behind open source. 🎁\n\n${URL}`)
    expect(presentsDraft(sender, 1, URL, 1)).toBe(`daniel has put 1 present and 1 ornament under the tree for the people behind open source. 🎁\n\n${URL}`)
    expect(presentsDraft(sender, 0, URL, 4)).toBe(`daniel has hung 4 ornaments on the tree for the people behind open source. 🎄\n\n${URL}`)
  })

  it('prefills each compose link with the draft alone', () => {
    const bluesky = new globalThis.URL(presentsShareLink(sender, 3, 'bluesky', URL))
    expect(`${bluesky.origin}${bluesky.pathname}`).toBe('https://bsky.app/intent/compose')
    expect(bluesky.searchParams.get('text')).toBe(presentsDraft(sender, 3, URL))
    const x = new globalThis.URL(presentsShareLink(sender, 3, 'x', URL))
    expect(`${x.origin}${x.pathname}`).toBe('https://x.com/intent/post')
    expect([...x.searchParams.keys()]).toEqual(['text'])
    expect(x.searchParams.get('text')).toBe(presentsDraft(sender, 3, URL))
  })
})

describe('scan card share drafts', () => {
  const URL = 'https://merrychristmas.dev/result/abc~def'

  it('names what was scanned and what was thanked, and names nobody', () => {
    expect(resultDraft({ people: 214, repo: 'nuxt/nuxt', thanked: 6 }, URL)).toBe(`214 people stand behind nuxt/nuxt. I’ve thanked 6 of them this Christmas. 🎄\n\n${URL}`)
    expect(resultDraft({ people: 1, repo: null, thanked: 0 }, URL)).toBe(`1 person stands behind my dependencies. Merry Christmas! 🎄\n\n${URL}`)
    expect(resultDraft({ people: 214, repo: 'nuxt/nuxt', thanked: 6 }, URL)).not.toContain('@')
  })

  it('prefills each compose link with the draft alone', () => {
    const card = { people: 214, repo: 'nuxt/nuxt', thanked: 6 }
    for (const platform of ['bluesky', 'x'] as const) {
      expect(new globalThis.URL(resultShareLink(card, platform, URL)).searchParams.get('text')).toBe(resultDraft(card, URL))
    }
  })
})

describe('recipient share drafts', () => {
  const page = 'https://merrychristmas.dev/to/icicle-css'

  it('writes the draft for whoever shares it', () => {
    expect(recipientShareDraft('icicle-css', page)).toBe(`Look what’s under the tree for icicle-css this Christmas 🎄\n\n${page}`)
    expect(recipientShareDraft(null, page)).toBe(`Look what’s under the tree for me this Christmas 🎄\n\n${page}`)
  })

  it('prefills each compose link with the draft alone', () => {
    for (const platform of ['bluesky', 'x'] as const) {
      expect(new globalThis.URL(recipientShareLink('icicle-css', platform, page)).searchParams.get('text')).toBe(recipientShareDraft('icicle-css', page))
    }
  })
})
