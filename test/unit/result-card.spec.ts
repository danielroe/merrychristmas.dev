import { describe, expect, it } from 'vitest'
import type { SignedResultCard } from '../../shared/utils/result-card'
import { decodeResultCard, MAX_CARD_LOGINS, MAX_CARD_PACKAGES, MAX_CARD_PEOPLE, RESULT_CARD_TOKEN } from '../../shared/utils/result-card'
import { readResultCard, signResultCard } from '../../server/utils/result-card'

const SECRET = 'result-card-test-secret-that-is-long-enough'
const CARD: SignedResultCard = {
  accountId: 1001,
  people: 214,
  packages: 88,
  thanked: 6,
  login: 'alice',
  thankedLogins: ['helper', 'maintainer-one'],
  repo: 'alice/app',
}
const UNNAMED: SignedResultCard = {
  accountId: null,
  people: 2,
  packages: 1,
  thanked: 1,
  login: null,
  thankedLogins: [],
  repo: null,
}

/** A payload as this site writes one, so a test can hand the reader anything at all. */
function payload(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
}

function signed(token: string): { payload: string, signature: string } {
  const at = token.lastIndexOf('~')
  return { payload: token.slice(0, at), signature: token.slice(at + 1) }
}

describe('a card token', () => {
  it('reads back the card it signed', async () => {
    expect(await readResultCard(await signResultCard(CARD, SECRET), SECRET)).toEqual(CARD)
    expect(await readResultCard(await signResultCard(UNNAMED, SECRET), SECRET)).toEqual(UNNAMED)
    expect(await signResultCard(CARD, SECRET)).toMatch(RESULT_CARD_TOKEN)
  })

  it('writes only the numbers for a card that names nobody', async () => {
    const { payload: body } = signed(await signResultCard(UNNAMED, SECRET))
    expect(JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))).toEqual({ p: 2, k: 1, t: 1 })
  })

  it('writes the account and the people it lists for a card that names it', async () => {
    const { payload: body } = signed(await signResultCard(CARD, SECRET))
    expect(JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))).toEqual({
      p: 214,
      k: 88,
      t: 6,
      a: 1001,
      n: 'alice',
      r: ['helper', 'maintainer-one'],
      o: 'alice/app',
    })
  })

  it('refuses a token whose numbers were edited', async () => {
    const { payload: body, signature } = signed(await signResultCard(CARD, SECRET))
    const card = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Record<string, unknown>
    for (const change of [{ p: 9999 }, { t: 0 }, { a: 2002 }, { n: 'someone-else' }, { o: 'someone/private' }, { r: ['someone-else'] }]) {
      const forged = payload({ ...card, ...change })
      expect(await readResultCard(`${forged}~${signature}`, SECRET), JSON.stringify(change)).toBeNull()
    }
  })

  it('refuses a token signed with another key', async () => {
    const token = await signResultCard(CARD, `${SECRET}-another`)
    expect(await readResultCard(token, SECRET)).toBeNull()
  })

  it('refuses anything that is not a token of this shape', async () => {
    for (const token of ['', '~', '~abcdefghijklmnopqrstuv', 'abcdefghijklmnopqrstuv~', 'abcdefghijklmnopqrstuv~short', 'not~a~token', `${'a'.repeat(2000)}~${'b'.repeat(22)}`]) {
      expect(await readResultCard(token, SECRET), JSON.stringify(token.slice(0, 40))).toBeNull()
    }
  })
})

describe('a card payload', () => {
  it('holds counts from one scan, and nothing out of reach of one', () => {
    expect(decodeResultCard(payload({ p: 2, k: 1, t: 0 }))).toEqual({ accountId: null, people: 2, packages: 1, thanked: 0, login: null, thankedLogins: [], repo: null })
    for (const counts of [
      { p: 0, k: 1, t: 0 },
      { p: MAX_CARD_PEOPLE + 1, k: 1, t: 0 },
      { p: 2, k: 0, t: 0 },
      { p: 2, k: MAX_CARD_PACKAGES + 1, t: 0 },
      { p: 2, k: 1, t: 3 },
      { p: 2.5, k: 1, t: 0 },
      { p: -2, k: 1, t: 0 },
      { p: '2', k: 1, t: 0 },
      { p: 2, k: 1 },
      { p: 2, k: 1, t: 0, a: 0, n: 'alice' },
      { p: 2, k: 1, t: 0, a: 1.5, n: 'alice' },
      { p: 2, k: 1, t: 0, a: '1001', n: 'alice' },
      {},
    ]) {
      expect(decodeResultCard(payload(counts)), JSON.stringify(counts)).toBeNull()
    }
  })

  it('keeps an account and the people it lists together', () => {
    for (const mismatch of [
      { p: 2, k: 1, t: 0, n: 'alice' },
      { p: 2, k: 1, t: 0, a: 1001 },
      { p: 2, k: 1, t: 1, r: ['helper'] },
      { p: 2, k: 1, t: 1, a: 1001, r: ['helper'] },
      { p: 2, k: 1, t: 1, a: 1001, n: 'alice', r: ['helper', 'tiny-org'] },
    ]) {
      expect(decodeResultCard(payload(mismatch)), JSON.stringify(mismatch)).toBeNull()
    }
  })

  it('refuses a name, a repository or people it could not show', () => {
    for (const extra of [
      { n: '<script>alert(1)</script>' },
      { n: '' },
      { o: 'alice' },
      { o: 'alice/app/extra' },
      { o: 'alice/..' },
      { o: '/app' },
      { r: ['helper', 'helper'] },
      { r: ['Helper', 'helper'] },
      { r: Array.from({ length: MAX_CARD_LOGINS + 1 }, (_, i) => `person-${i}`) },
      { r: 'helper' },
    ]) {
      expect(decodeResultCard(payload({ p: 2, k: 1, t: 2, a: 1001, n: 'alice', ...extra })), JSON.stringify(extra)).toBeNull()
    }
  })

  it('keeps a name, a repository and the people it lists', () => {
    expect(decodeResultCard(payload({ p: 3, k: 2, t: 2, a: 1001, n: 'alice', o: 'alice/app', r: ['helper', 'maintainer-one'] }))).toEqual({
      accountId: 1001,
      people: 3,
      packages: 2,
      thanked: 2,
      login: 'alice',
      thankedLogins: ['helper', 'maintainer-one'],
      repo: 'alice/app',
    })
  })

  it('refuses a payload that is not JSON, or not an object', () => {
    expect(decodeResultCard('')).toBeNull()
    expect(decodeResultCard('not base64!')).toBeNull()
    expect(decodeResultCard(payload([2, 1, 0]))).toBeNull()
    expect(decodeResultCard(payload('a card'))).toBeNull()
    expect(decodeResultCard(payload(null))).toBeNull()
  })
})
