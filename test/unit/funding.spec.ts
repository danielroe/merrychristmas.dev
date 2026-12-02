import { describe, expect, it } from 'vitest'
import { MAX_FUNDING_BYTES, parseFundingFile } from '../../server/utils/discovery/funding'
import { createGitHubClient } from '../../server/utils/github'
import { createFakeFetch } from '../fixtures/github/fake-github'
import { createWorld } from '../fixtures/github/world'

describe('parseFundingFile', () => {
  it('reads every documented platform into its fixed link', () => {
    expect(parseFundingFile([
      'github: [octocat, surftocat]',
      'patreon: octocat',
      'open_collective: octo-collective',
      'ko_fi: octo',
      'tidelift: npm/@octo/package',
      'community_bridge: octo-project',
      'liberapay: octo',
      'issuehunt: octo',
      'lfx_crowdfunding: octo-project',
      'polar: octo',
      'buy_me_a_coffee: octo',
      'thanks_dev: u/gh/octocat',
      'custom: ["https://www.paypal.me/octocat", octocat.com]',
    ].join('\n'))).toEqual([
      { platform: 'GITHUB', url: 'https://github.com/octocat' },
      { platform: 'GITHUB', url: 'https://github.com/surftocat' },
      { platform: 'PATREON', url: 'https://patreon.com/octocat' },
      { platform: 'OPEN_COLLECTIVE', url: 'https://opencollective.com/octo-collective' },
      { platform: 'KO_FI', url: 'https://ko-fi.com/octo' },
      { platform: 'TIDELIFT', url: 'https://tidelift.com/funding/github/npm/%40octo/package' },
      { platform: 'COMMUNITY_BRIDGE', url: 'https://funding.communitybridge.org/projects/octo-project' },
      { platform: 'LIBERAPAY', url: 'https://liberapay.com/octo' },
      { platform: 'ISSUEHUNT', url: 'https://issuehunt.io/r/octo' },
      { platform: 'LFX_CROWDFUNDING', url: 'https://crowdfunding.lfx.linuxfoundation.org/projects/octo-project' },
      { platform: 'POLAR', url: 'https://polar.sh/octo' },
      { platform: 'BUY_ME_A_COFFEE', url: 'https://buymeacoffee.com/octo' },
      { platform: 'THANKS_DEV', url: 'https://thanks.dev/u/gh/octocat' },
      { platform: 'CUSTOM', url: 'https://www.paypal.me/octocat' },
    ])
  })

  it('reads GitHub\'s template, whose values are all empty, as no links', () => {
    expect(parseFundingFile([
      '# These are supported funding model platforms',
      '',
      'github: # Replace with up to 4 GitHub Sponsors-enabled usernames e.g., [user1, user2]',
      'patreon: # Replace with a single Patreon username',
      'custom: # Replace with up to 4 custom sponsorship URLs e.g., [\'link1\', \'link2\']',
    ].join('\n'))).toEqual([])
  })

  it.each([
    ['a GitHub value that is not a login', 'github: [octo/cat, "-bad", "a b", "x".repeat(40), 12]'],
    ['a GitHub value that is a mapping', 'github: { login: octocat }'],
    ['a custom link that is not https', 'custom: ["javascript:alert(1)", "http://example.com", "data:text/html,hi", "//example.com"]'],
    ['a custom link with credentials', 'custom: "https://user:pass@example.com"'],
    ['a platform name with a path or query', 'patreon: "../../evil"\nko_fi: "a?b=c"\nopen_collective: "x/../../y"'],
    ['a platform name that is a URL', 'patreon: "https://evil.example"'],
    ['a Tidelift value on an unknown platform', 'tidelift: evil/package'],
    ['an unknown key', 'paypal: octocat\nevil: "https://evil.example"'],
    ['a list at the top level', '- github: octocat'],
    ['a plain string', 'octocat'],
    ['an alias', 'name: &a octocat\ngithub: *a'],
    ['a duplicate key', 'github: octocat\ngithub: surftocat'],
    ['invalid YAML', 'github: [octocat'],
    ['a prototype key', '__proto__: { github: octocat }\nconstructor: octocat'],
  ])('gives no link for %s', (_, text) => {
    expect(parseFundingFile(text.replace('"x".repeat(40)', 'x'.repeat(40)))).toEqual([])
  })

  it('keeps at most five GitHub accounts and four custom links, without duplicates', () => {
    const links = parseFundingFile([
      'github: [a, b, c, d, e, f, a]',
      `custom: [${Array.from({ length: 6 }, (_, i) => `"https://example.com/${i}"`).join(', ')}]`,
    ].join('\n'))
    expect(links.filter(l => l.platform === 'GITHUB').map(l => l.url)).toEqual(['a', 'b', 'c', 'd', 'e'].map(l => `https://github.com/${l}`))
    expect(links.filter(l => l.platform === 'CUSTOM')).toHaveLength(4)
  })

  it('refuses a file larger than the limit', () => {
    expect(parseFundingFile(`github: octocat\n${'#'.repeat(MAX_FUNDING_BYTES)}`)).toEqual([])
  })
})

describe('the test GitHub', () => {
  async function query(scopes: string[] | undefined, text: string, variables: Record<string, unknown> = {}) {
    const world = createWorld()
    if (scopes) {
      world.scopes = { alice: scopes }
    }
    const github = createGitHubClient('gho_alice', { fetch: createFakeFetch(world) })
    return await github.graphql(text, variables)
  }

  it('refuses funding links without the public_repo scope, as GitHub does', async () => {
    const funding = 'query { r0: repository(owner: "one", name: "core") { nameWithOwner fundingLinks { platform url } } }'
    const { data, errors } = await query(undefined, funding)
    expect(data).toBeNull()
    expect(errors).toEqual(['platform', 'url'].map(field => expect.objectContaining({
      type: 'INSUFFICIENT_SCOPES',
      message: expect.stringContaining(`The '${field}' field requires one of the following scopes: ['public_repo'], but your token has only been granted the: ['read:user'] scopes.`),
    })))
    expect((await query(['read:user', 'public_repo'], funding)).errors).toEqual([])
    expect((await query(['repo'], funding)).errors).toEqual([])
  })

  it.each([
    ['repository names', 'query { r0: repository(owner: "one", name: "core") { nameWithOwner isPrivate } }'],
    ['Sponsors listings by node ID', 'query($ids: [ID!]!) { nodes(ids: $ids) { ... on User { databaseId hasSponsorsListing sponsors(first: 1) { totalCount } } } }'],
    ['funded accounts', 'query($l0: String!) { a0: repositoryOwner(login: $l0) { __typename ... on Organization { databaseId login avatarUrl hasSponsorsListing sponsors(first: 1) { totalCount } } } }'],
  ])('allows %s with read:user, as GitHub does', async (_, text) => {
    expect((await query(undefined, text, { ids: ['U_fake2001'], l0: 'tiny-org' })).errors).toEqual([])
  })

  it('refuses the viewer\'s sponsorships without the read:user scope', async () => {
    const sponsorships = 'query { viewer { login sponsorshipsAsSponsor(first: 10) { nodes { id } } } }'
    expect((await query([], sponsorships)).errors).toEqual([expect.objectContaining({ type: 'INSUFFICIENT_SCOPES' })])
    expect((await query(['user'], sponsorships)).errors).toEqual([])
    expect((await query(undefined, sponsorships)).errors).toEqual([])
  })
})
