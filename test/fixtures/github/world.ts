import type { FakeWorld } from './fake-github.ts'

export const NOW = new Date('2026-12-01T12:00:00Z')

/** The accounts, sponsorships, repositories and packages the tests run against. */
export function createWorld(): FakeWorld {
  const world: FakeWorld = {
    now: NOW.getTime() / 1000,
    accounts: [
      { id: 1001, login: 'alice', type: 'User' },
      { id: 1002, login: 'bob', type: 'User' },
      { id: 1003, login: 'carol', type: 'User' },
      {
        id: 2001,
        login: 'maintainer-one',
        type: 'User',
        hasSponsorsListing: true,
        sponsorsCount: 3,
        twitterUsername: 'maintainer_one',
        socialAccounts: [
          { provider: 'BLUESKY', url: 'https://bsky.app/profile/maintainer-one.bsky.social' },
          { provider: 'MASTODON', url: 'https://mastodon.social/@one' },
        ],
      },
      {
        id: 2002,
        login: 'maintainer-two',
        type: 'User',
        hasSponsorsListing: true,
        sponsorsCount: 250,
        twitterUsername: 'two two',
        socialAccounts: [
          { provider: 'BLUESKY', url: 'https://bsky.app/profile/did:plc:ewvi7nxzyoun6zhxrhs64oiz' },
          { provider: 'GENERIC', url: 'https://bsky.app/profile/someone-else.bsky.social' },
          { provider: 'TWITTER', url: 'https://x.com/two_x' },
        ],
      },
      { id: 2003, login: 'helper', type: 'User', activity: 'insufficient-data' },
      { id: 2005, login: 'patchy-dev', type: 'User', activity: 'mixed' },
      { id: 4003, login: 'busy-script', type: 'User', activity: 'automation' },
      { id: 2004, login: 'old-timer', type: 'User', hasSponsorsListing: true, sponsorsCount: 1 },
      { id: 3001, login: 'tiny-org', type: 'Organization', hasSponsorsListing: true, sponsorsCount: 12, twitterUsername: 'tinyorg' },
      { id: 4001, login: 'renovate[bot]', type: 'Bot' },
      { id: 4002, login: 'renovate-bot', type: 'User' },
      { id: 4004, login: 'some-app', type: 'Bot' },
      { id: 1004, login: 'dave', type: 'User' },
      { id: 1005, login: 'erin', type: 'User' },
      ...Array.from({ length: 150 }, (_, i) => ({ id: 5001 + i, login: `maint-${String(i + 1).padStart(3, '0')}`, type: 'User' as const })),
    ],
    codes: { 'alice': 'alice', 'bob': 'bob', 'carol': 'carol', 'dave': 'dave', 'erin': 'erin', 'maintainer-one': 'maintainer-one', 'broken-profile': 'alice' },
    brokenCodes: { 'broken-token': 'token', 'broken-profile': 'profile' },
    sponsorships: {
      alice: [
        { id: 'S_kwDOAliceOne01', createdAt: '2022-03-04T10:00:00Z', to: 'maintainer-one', tier: { monthlyPriceInCents: 104729 } },
        { id: 'MDExOlNwb25zb3JzaGlwMTAwMjAwMQ==', createdAt: '2026-12-01T00:00:00Z', to: 'tiny-org', tier: { monthlyPriceInCents: 130363 } },
        { id: 'S_kwDOAlicePast1', createdAt: '2026-02-07T09:00:00Z', isOneTimePayment: true, isActive: false, to: 'helper' },
        { id: 'S_kwDOAliceSecr1', createdAt: '2026-11-30T23:59:59Z', privacyLevel: 'PRIVATE', to: 'maintainer-two', tier: null },
      ],
      bob: [
        { id: 'S_kwDOBobOne0001', createdAt: '2024-06-01T00:00:00Z', isOneTimePayment: true, to: 'maintainer-one', tier: { monthlyPriceInCents: 271828 } },
      ],
      dave: Array.from({ length: 150 }, (_, i) => ({ id: `S_kwDODave${String(i + 1).padStart(4, '0')}`, createdAt: '2025-01-01T00:00:00Z', to: `maint-${String(i + 1).padStart(3, '0')}` })),
      erin: Array.from({ length: 12 }, (_, i) => ({ id: `S_kwDOErin${String(i + 1).padStart(4, '0')}`, createdAt: '2025-06-01T00:00:00Z', to: `maint-${String(i + 1).padStart(3, '0')}`, privacyLevel: i === 11 ? 'PRIVATE' as const : 'PUBLIC' as const })),
    },
    repos: [
      {
        owner: 'one',
        name: 'core',
        files: {
          '.github/FUNDING.yml': [
            'github: [maintainer-one, tiny-org]',
            'open_collective: one',
            'patreon: # Replace with a single Patreon username',
            'custom: ["javascript:alert(1)"]',
            '',
          ].join('\n'),
        },
        pendingResponses: 2,
        contributors: [
          { login: 'maintainer-one', weeklyCommits: [5, 5, 5, 5] },
          { login: 'busy-script', weeklyCommits: [3, 3, 3] },
          { login: 'patchy-dev', weeklyCommits: [2, 0, 2] },
          { login: 'helper', weeklyCommits: [1] },
          { login: 'renovate[bot]', weeklyCommits: [40] },
          { login: 'renovate-bot', weeklyCommits: [40] },
          { login: 'old-timer', weeklyCommits: [9, ...Array.from({ length: 55 }, () => 0)] },
        ],
      },
      {
        owner: 'two',
        name: 'utils',
        canonical: 'two-org/utils',
        contributors: [
          { login: 'maintainer-two', weeklyCommits: [50] },
          { login: 'helper', weeklyCommits: [2, 2] },
        ],
      },
      { owner: 'two-org', name: '.github', files: { 'profile/README.md': '# Two', '.github/funding.yml': 'open_collective: two\n' } },
      { owner: 'three', name: 'empty', empty: true },
      { owner: 'three', name: '.github', files: { 'funding.yml': 'liberapay: three\n', 'README.md': '# Three' } },
      {
        owner: 'four',
        name: 'lib',
        files: { '.github/funding.yml': 'github: tiny-org\n', '.github/workflows/ci.yml': 'on: push\n' },
        contributors: [
          { login: 'maintainer-two', weeklyCommits: [3] },
          { login: 'helper', weeklyCommits: [4] },
        ],
      },
      { owner: 'secret', name: 'repo', isPrivate: true },
      {
        owner: 'alice',
        name: 'app',
        pushedAt: '2026-11-20T10:00:00Z',
        files: {
          'package.json': JSON.stringify({ name: 'app', dependencies: { 'one-core': '^1.0.0' }, devDependencies: { 'two-utils': '^2.0.0' } }),
          'pnpm-lock.yaml': [
            'lockfileVersion: \'9.0\'',
            '',
            'importers:',
            '',
            '  .:',
            '    dependencies:',
            '      one-core:',
            '        specifier: ^1.0.0',
            '        version: 1.0.0',
            '    devDependencies:',
            '      two-utils:',
            '        specifier: ^2.0.0',
            '        version: 2.0.0',
            '',
            'packages:',
            '',
            '  one-core@1.0.0:',
            '    resolution: {integrity: sha512-x}',
            '',
            '  two-utils@2.0.0:',
            '    resolution: {integrity: sha512-y}',
            '',
            '  three-empty@1.0.0:',
            '    resolution: {integrity: sha512-z}',
            '',
          ].join('\n'),
          'README.md': '# app',
        },
      },
    ],
    packages: {
      'one-core': { type: 'git', url: 'git+https://github.com/one/core.git' },
      'one-core-helpers': { type: 'git', url: 'https://github.com/one/core.git', directory: 'packages/helpers' },
      'two-utils': 'github:two/utils',
      'two-utils-renamed': 'https://github.com/two-org/utils',
      'three-empty': 'three/empty',
      'four-lib': 'four/lib',
      'secret-thing': 'git@github.com:secret/repo.git',
      'gitlab-thing': 'gitlab:someone/thing',
      'no-repo': null,
    },
    ecosystemPackages: {
      'cargo:one-core': 'https://github.com/one/core',
      'cargo:four-lib': 'https://github.com/four/lib',
    },
    rateLimitRemaining: { carol: 20 },
    scopes: {},
  }
  world.repos.push({ ...world.repos.find(r => r.owner === 'alice' && r.name === 'app')!, owner: 'dave' })
  return world
}
