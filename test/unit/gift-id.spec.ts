import { describe, expect, it } from 'vitest'
import { GIFT_ID_PATTERN } from '../../shared/types/gift'
import { createGiftId, createSourceHash, ornamentSourceKey, presentSourceKey, resolveGiftIdSecret } from '../../server/utils/gift-id'

const SECRET = 'test-secret-that-is-long-enough-to-use-0123'

async function hmac(message: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return Buffer.from(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))).toString('hex').slice(0, 20)
}

describe('gift IDs', () => {
  it('keys the source as HMAC-SHA256 of "source:", kind and source key', async () => {
    expect(await createSourceHash(SECRET, 'present', presentSourceKey('S_kwDOAliceOne01'))).toBe('1e78010de6d5507f2f33467707f4b3ad3870848dee4beb1ecb66d98203b3e231')
    expect(await createSourceHash(SECRET, 'ornament', ornamentSourceKey(1001, 2001))).toBe('140c4103e2e0000d512a9da46c207b5ef015e8e11ec966675cf661962a080237')
  })

  it('derives an open ID from "gift:", kind, "open" and source hash, and an anonymous one with its nonce too, cut to 20 hex characters', async () => {
    const present = await createSourceHash(SECRET, 'present', presentSourceKey('S_kwDOAliceOne01'))
    expect(await createGiftId(SECRET, 'present', present, null)).toBe('f6ea5e48f0751a05f996')
    expect(await createGiftId(SECRET, 'present', present, '0'.repeat(32))).toBe(await hmac(`gift:present:anonymous:${'0'.repeat(32)}:${present}`))
    const ornament = await createSourceHash(SECRET, 'ornament', ornamentSourceKey(1001, 2001))
    expect(await createGiftId(SECRET, 'ornament', ornament, null)).toBe('0a5c9595faf35dba2f7e')
  })

  it('matches the public ID pattern', async () => {
    expect(await createGiftId(SECRET, 'present', 'anything', null)).toMatch(GIFT_ID_PATTERN)
    expect(await createGiftId(SECRET, 'present', 'anything', 'f'.repeat(32))).toMatch(GIFT_ID_PATTERN)
  })

  it('differs by kind, mode, nonce, source and secret', async () => {
    const source = await createSourceHash(SECRET, 'ornament', '1001:2001')
    const ids = new Set([
      await createGiftId(SECRET, 'present', source, null),
      await createGiftId(SECRET, 'ornament', source, null),
      await createGiftId(SECRET, 'ornament', source, '0'.repeat(32)),
      await createGiftId(SECRET, 'ornament', source, '1'.repeat(32)),
      await createGiftId(SECRET, 'ornament', await createSourceHash(SECRET, 'ornament', '2001:1001'), null),
      await createGiftId(`${SECRET}-other`, 'ornament', source, null),
    ])
    expect(ids.size).toBe(6)
    expect(source).not.toBe(await createSourceHash(SECRET, 'present', '1001:2001'))
  })
})

describe('resolveGiftIdSecret', () => {
  it('uses the configured secret', () => {
    expect(resolveGiftIdSecret(SECRET, false)).toBe(SECRET)
  })

  it.each([undefined, '', 'too-short'])('fails loudly outside development when the secret is %j', (value) => {
    expect(() => resolveGiftIdSecret(value, false)).toThrow(/NUXT_GIFT_ID_SECRET/)
    try {
      resolveGiftIdSecret(value, false)
    }
    catch (error) {
      expect(error).toMatchObject({ status: 500 })
    }
  })

  it('accepts a 32-character secret and refuses a shorter one, saying how long it is', () => {
    expect(resolveGiftIdSecret('a'.repeat(32), false)).toBe('a'.repeat(32))
    expect(() => resolveGiftIdSecret('a'.repeat(31), false)).toThrow('`NUXT_GIFT_ID_SECRET` is 31 characters long. Set it to at least 32 characters')
  })

  it('generates one throwaway secret per process in development', () => {
    const first = resolveGiftIdSecret(undefined, true)
    expect(first).toMatch(/^[0-9a-f]{64}$/)
    expect(resolveGiftIdSecret('', true)).toBe(first)
  })
})
