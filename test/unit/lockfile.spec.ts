import { readFileSync } from 'node:fs'
import { parse as parseToml } from 'smol-toml'
import { describe, expect, it } from 'vitest'
import { ManifestParseError, mergeManifests, parseManifest, parseSources, selectPackages } from '../../shared/utils/discovery/lockfile'
import { parsePnpmLock, parsePnpmLockAsYaml } from '../../shared/utils/discovery/lockfile/pnpm'
import { scanPnpmLock } from '../../shared/utils/discovery/lockfile/pnpm-scan'

function fixture(name: string) {
  return readFileSync(new URL(`../fixtures/lockfiles/${name}`, import.meta.url), 'utf8')
}

const ALL = [
  '@babel/code-frame',
  '@babel/helper-validator-identifier',
  'ansi-regex',
  'ansi-styles',
  'chalk',
  'color-convert',
  'color-name',
  'has-flag',
  'js-tokens',
  'picocolors',
  'strip-ansi',
  'supports-color',
  'ufo',
]
const DIRECT = ['@babel/code-frame', 'chalk', 'picocolors', 'strip-ansi', 'ufo']

function names(manifest: ReturnType<typeof parseManifest>) {
  return manifest.packages.map(p => p.name)
}

function directNames(manifest: ReturnType<typeof parseManifest>) {
  return manifest.packages.filter(p => p.direct).map(p => p.name)
}

describe('parseManifest', () => {
  it.each([
    ['pnpm-v9.pnpm-lock.yaml', 'pnpm'],
    ['npm-v3.package-lock.json', 'npm'],
    ['yarn-berry.yarn.lock', 'yarn-berry'],
    ['bun.bun.lock', 'bun'],
  ] as const)('reads every package and the direct ones from %s', (file, format) => {
    const manifest = parseManifest(fixture(file))
    expect(manifest.format).toBe(format)
    expect(manifest.knowsDirect).toBe(true)
    expect(names(manifest)).toEqual(ALL)
    expect(directNames(manifest)).toEqual(DIRECT)
  })

  it.each([
    ['yarn-classic.yarn.lock', 'yarn-classic'],
    ['npm-v1.package-lock.json', 'npm'],
  ] as const)('reads every package from %s, which does not mark direct dependencies', (file, format) => {
    const manifest = parseManifest(fixture(file))
    expect(manifest.format).toBe(format)
    expect(manifest.knowsDirect).toBe(false)
    expect(names(manifest)).toEqual(ALL)
    expect(directNames(manifest)).toEqual([])
  })

  it('marks direct dependencies from a package.json', () => {
    const manifest = parseManifest(fixture('package.fixture.json'))
    expect(manifest.format).toBe('package-json')
    expect(names(manifest)).toEqual(DIRECT)
    expect(directNames(manifest)).toEqual(DIRECT)
  })

  it('combines a classic yarn.lock with its package.json', () => {
    const packages = mergeManifests([
      parseManifest(fixture('yarn-classic.yarn.lock')),
      parseManifest(fixture('package.fixture.json')),
    ])
    expect(packages.map(p => p.name)).toEqual(ALL)
    expect(packages.filter(p => p.direct).map(p => p.name)).toEqual(DIRECT)
  })

  it('parses and combines several sources at once', () => {
    const { manifests, packages } = parseSources([
      { name: 'yarn.lock', content: fixture('yarn-classic.yarn.lock') },
      { name: 'package.json', content: fixture('package.fixture.json') },
    ])
    expect(manifests.map(m => m.format)).toEqual(['yarn-classic', 'package-json'])
    expect(packages).toEqual(mergeManifests(manifests))
  })

  it('names the source that is not a supported format', () => {
    expect(() => parseSources([
      { name: 'package.json', content: fixture('package.fixture.json') },
      { name: 'notes.txt', content: 'hello' },
    ])).toThrow(new ManifestParseError('notes.txt: This is not a supported file. These work: pnpm-lock.yaml, package-lock.json, yarn.lock, bun.lock, package.json, Cargo.lock, uv.lock, poetry.lock, pyproject.toml, requirements.txt, Gemfile.lock, go.mod, composer.lock, composer.json.'))
  })

  it.each([
    'pnpm-workspaces.pnpm-lock.yaml',
    'npm-workspaces.package-lock.json',
    'yarn-berry-workspaces.yarn.lock',
    'bun-workspaces.bun.lock',
  ])('treats every workspace dependency as direct and skips the workspace packages in %s', (file) => {
    const manifest = parseManifest(fixture(file))
    expect(names(manifest)).toEqual(['color-name', 'defu', 'has-flag'])
    expect(directNames(manifest)).toEqual(['color-name', 'defu', 'has-flag'])
  })

  it('skips the environment document of a multi-document pnpm-lock.yaml', () => {
    const manifest = parseManifest(fixture('pnpm-multi-document.pnpm-lock.yaml'))
    const all = names(manifest)
    expect(all).not.toContain('pnpm')
    expect(all.some(name => name.startsWith('@pnpm/exe'))).toBe(false)
    expect(all).toContain('vitest')
    expect(all).toContain('@vue/shared')
    expect(all.length).toBeGreaterThan(500)
    expect(directNames(manifest)).toEqual(expect.arrayContaining(['nuxt-nightly', 'vue', 'vitest', '@nuxt/test-utils']))
    expect(directNames(manifest)).not.toContain('nuxt')
  })

  it('reads lockfile v6 keys', () => {
    const manifest = parseManifest(fixture('pnpm-v6.pnpm-lock.yaml'))
    expect(names(manifest)).toEqual(expect.arrayContaining(['@babel/code-frame', '@babel/helper-compilation-targets', 'ufo', 'vitest']))
    expect(directNames(manifest)).toEqual(expect.arrayContaining(['@types/node', 'vitest', 'typescript']))
    expect(names(manifest).every(name => !name.includes('('))).toBe(true)
  })

  it('reads lockfile v5 keys', () => {
    const manifest = parseManifest(fixture('pnpm-v5.pnpm-lock.yaml'))
    expect(names(manifest)).toEqual(expect.arrayContaining(['@ampproject/remapping', '@babel/helper-compilation-targets', '@nuxtjs/eslint-config-typescript', 'vitest']))
    expect(directNames(manifest)).toEqual(expect.arrayContaining(['@nuxtjs/eslint-config-typescript', 'vitest', 'c8']))
    expect(names(manifest)).toContain('string_decoder')
    expect(names(manifest).every(name => !/\/\d/.test(name))).toBe(true)
  })

  it('rejects text that is not a supported file', () => {
    expect(() => parseManifest('hello: world')).toThrow(ManifestParseError)
    expect(() => parseManifest('{ not json')).toThrow(ManifestParseError)
  })

  it('reads Yarn 2+ dependencies on the latest and next tags as the tagged packages', () => {
    const manifest = parseManifest(fixture('yarn-berry-tags.yarn.lock'))
    expect(names(manifest)).toEqual(['ansi-styles', 'chalk', 'color-convert', 'color-name', 'defu', 'has-flag', 'supports-color', 'ufo'])
    expect(directNames(manifest)).toEqual(['chalk', 'defu', 'ufo'])
  })

  it('drops names that are not valid package names', () => {
    const manifest = parseManifest(JSON.stringify({ dependencies: { '../evil': '1.0.0', 'ok': '1.0.0', '@a/b/c': '1' } }))
    expect(names(manifest)).toEqual(['ok'])
  })
})

describe('parseManifest in other ecosystems', () => {
  it.each([
    ['workspace.Cargo.lock', 'cargo', 'cargo', ['anyhow', 'memchr', 'serde', 'serde_derive'], ['anyhow', 'memchr', 'serde']],
    ['project.uv.lock', 'uv', 'pypi', ['certifi', 'click', 'iniconfig', 'pytest', 'requests', 'typing-extensions'], ['click', 'pytest', 'requests']],
    ['project.pyproject.toml', 'pyproject', 'pypi', ['celery', 'django', 'pytest', 'requests', 'ruff', 'sphinx', 'zope-interface'], ['celery', 'django', 'pytest', 'requests', 'ruff', 'sphinx', 'zope-interface']],
    ['compiled.requirements.txt', 'requirements', 'pypi', ['certifi', 'django', 'django-extensions', 'requests', 'sqlparse'], ['django', 'django-extensions', 'requests']],
    ['plain.requirements.txt', 'requirements', 'pypi', ['django', 'requests', 'typing-extensions'], ['django', 'requests', 'typing-extensions']],
    ['app.Gemfile.lock', 'gemfile', 'gem', ['actionpack', 'hkdf', 'nokogiri', 'racc', 'rack', 'rails'], ['nokogiri', 'rails']],
    ['app.go.mod', 'go-mod', 'golang', ['charm.land/bubbles/v2', 'github.com/inconshreveable/mousetrap', 'github.com/spf13/cobra', 'golang.org/x/text', 'gopkg.in/yaml.v3'], ['github.com/spf13/cobra', 'golang.org/x/text', 'gopkg.in/yaml.v3']],
    ['app.composer.json', 'composer-json', 'composer', ['laravel/framework', 'phpunit/phpunit'], ['laravel/framework', 'phpunit/phpunit']],
  ] as const)('reads every registry package and the direct ones from %s', (file, format, ecosystem, all, direct) => {
    const manifest = parseManifest(fixture(file), { parseToml })
    expect(manifest.format).toBe(format)
    expect(manifest.knowsDirect).toBe(true)
    expect(manifest.packages.every(p => p.ecosystem === ecosystem)).toBe(true)
    expect(names(manifest)).toEqual(all)
    expect(directNames(manifest)).toEqual(direct)
  })

  it.each([
    ['project.poetry.lock', 'poetry', 'pypi', ['certifi', 'django', 'internal-tools', 'sqlparse', 'zope-interface']],
    ['app.composer.lock', 'composer', 'composer', ['laravel/framework', 'monolog/monolog', 'phpunit/phpunit']],
  ] as const)('reads every registry package from %s, which does not mark direct dependencies', (file, format, ecosystem, all) => {
    const manifest = parseManifest(fixture(file), { parseToml })
    expect(manifest.format).toBe(format)
    expect(manifest.knowsDirect).toBe(false)
    expect(manifest.packages.every(p => p.ecosystem === ecosystem)).toBe(true)
    expect(names(manifest)).toEqual(all)
    expect(directNames(manifest)).toEqual([])
  })

  it('reads the direct dependencies of a virtual uv workspace from its manifest', () => {
    const manifest = parseManifest([
      'version = 1',
      'requires-python = ">=3.12"',
      '',
      '[manifest]',
      'members = ["api"]',
      'requirements = [{ name = "httpx" }]',
      '',
      '[manifest.dependency-groups]',
      'dev = [{ name = "ruff" }]',
      '',
      '[[package]]',
      'name = "api"',
      'version = "0.1.0"',
      'source = { editable = "api" }',
      '',
      '[[package]]',
      'name = "httpx"',
      'version = "0.28.1"',
      'source = { registry = "https://pypi.org/simple" }',
      '',
      '[[package]]',
      'name = "ruff"',
      'version = "0.12.0"',
      'source = { registry = "https://pypi.org/simple" }',
    ].join('\n'), { parseToml })
    expect(manifest.format).toBe('uv')
    expect(directNames(manifest)).toEqual(['httpx', 'ruff'])
  })

  it('combines files from several ecosystems, keeping packages of the same name apart', () => {
    const packages = mergeManifests([
      parseManifest('requests==2.32.4\n'),
      parseManifest(JSON.stringify({ dependencies: { requests: '^2.88.0' } })),
    ])
    expect(packages).toEqual([
      { ecosystem: 'npm', name: 'requests', direct: true },
      { ecosystem: 'pypi', name: 'requests', direct: true },
    ])
  })

  it.each([
    ['a word', 'hello'],
    ['prose', 'Some notes about this project.\nNothing to see here.'],
    ['bare names without versions', 'flask\nrequests\n'],
    ['TOML that is not a manifest', '[server]\nport = 8080\n'],
    ['environment variables', 'API_KEY=secret\nDEBUG=true\n'],
  ])('rejects %s', (_, text) => {
    expect(() => parseManifest(text, { parseToml })).toThrow(ManifestParseError)
  })

  it('reads a pyproject.toml with no dependencies as an empty manifest', () => {
    expect(parseManifest('[tool.ruff]\nline-length = 100\n', { parseToml })).toEqual({ format: 'pyproject', packages: [], knowsDirect: true })
  })

  it('skips a file that is not a supported format when asked, as long as another one is', () => {
    const sources = [
      { name: 'requirements.txt', content: '-r base.txt\n' },
      { name: 'Cargo.lock', content: fixture('workspace.Cargo.lock') },
    ]
    expect(() => parseSources(sources, { parseToml })).toThrow(new ManifestParseError('requirements.txt: This is not a supported file. These work: pnpm-lock.yaml, package-lock.json, yarn.lock, bun.lock, package.json, Cargo.lock, uv.lock, poetry.lock, pyproject.toml, requirements.txt, Gemfile.lock, go.mod, composer.lock, composer.json.'))
    expect(parseSources(sources, { parseToml, skipUnsupported: true }).manifests.map(m => m.format)).toEqual(['cargo'])
    expect(() => parseSources(sources.slice(0, 1), { parseToml, skipUnsupported: true })).toThrow(ManifestParseError)
  })

  it('drops names that are not valid in their ecosystem', () => {
    const manifest = parseManifest(JSON.stringify({ 'content-hash': 'x', 'packages': [{ name: 'php' }, { name: 'Vendor/Package' }, { name: '../evil/x' }] }))
    expect(names(manifest)).toEqual(['vendor/package'])
  })
})

describe('the line scan of pnpm-lock.yaml', () => {
  const lockfiles: [string, string][] = [
    ...['pnpm-v5', 'pnpm-v6', 'pnpm-v9', 'pnpm-multi-document', 'pnpm-workspaces'].map(name => [name, fixture(`${name}.pnpm-lock.yaml`)] as [string, string]),
    ['this repository', readFileSync(new URL('../../pnpm-lock.yaml', import.meta.url), 'utf8')],
    ['an alias, a link and an empty importer', [
      'lockfileVersion: \'9.0\'',
      'importers:',
      '  .:',
      '    dependencies:',
      '      my-ufo:',
      '        specifier: npm:ufo@^1.5.0',
      '        version: ufo@1.5.4',
      '      \'@scope/local\':',
      '        specifier: link:../local',
      '        version: link:../local',
      '      plain: 1.0.0',
      '  packages/empty: {}',
      'packages:',
      '  \'@scope/a@1.0.0(react@18.0.0)\':',
      '    resolution: {integrity: sha512-x}',
      '  ufo@1.5.4:',
      '    resolution: {tarball: https://example.com/ufo.tgz}',
      '    name: ufo',
      '    version: 1.5.4',
      '',
    ].join('\n')],
  ]

  it.each(lockfiles)('reads %s exactly as the YAML parser does', (_, text) => {
    expect(scanPnpmLock(text)).not.toBeNull()
    const scanned = parsePnpmLock(text)
    expect(scanned.packages.some(p => p.direct)).toBe(true)
    expect(scanned).toEqual(parsePnpmLockAsYaml(text))
  })

  it.each([
    ['an anchor', 'lockfileVersion: \'9.0\'\nimporters:\n  .:\n    dependencies: &deps\n      a:\n        version: 1.0.0\n  other:\n    dependencies: *deps\n'],
    ['a flow mapping', 'lockfileVersion: \'9.0\'\nimporters:\n  .:\n    dependencies: {a: {specifier: ^1.0.0, version: 1.0.0}}\n'],
    ['a tab', 'lockfileVersion: \'9.0\'\nimporters:\n  .:\n    dependencies:\n\t  a: 1.0.0\n'],
    ['a block scalar', 'lockfileVersion: \'9.0\'\npackages:\n  a@1.0.0:\n    name: |\n      b\n'],
    ['a duplicate key', 'lockfileVersion: \'9.0\'\nimporters:\n  .:\n    dependencies:\n      a: 1.0.0\n      a: 2.0.0\n'],
    ['a comment after a value', 'lockfileVersion: \'9.0\'\nimporters:\n  .:\n    dependencies:\n      a: 1.0.0 # pinned\n'],
  ])('leaves %s to the YAML parser, with the same result', (_, text) => {
    expect(scanPnpmLock(text)).toBeNull()
    expect(parsePnpmLock(text)).toEqual(parsePnpmLockAsYaml(text))
  })
})

describe('selectPackages', () => {
  it('keeps direct dependencies first when cutting to the limit', () => {
    const selected = selectPackages([
      { ecosystem: 'npm', name: 'a', direct: false },
      { ecosystem: 'npm', name: 'b', direct: true },
      { ecosystem: 'npm', name: 'c', direct: false },
      { ecosystem: 'npm', name: 'd', direct: true },
    ], 3)
    expect(selected).toEqual([
      { ecosystem: 'npm', name: 'b', direct: true },
      { ecosystem: 'npm', name: 'd', direct: true },
      { ecosystem: 'npm', name: 'a', direct: false },
    ])
  })
})
