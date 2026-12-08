/**
 * `pnpm examples` regenerates the example scans on `/discover`, which a visitor can browse without
 * signing in. It reads each project's lockfile and manifest through GitHub, scans its packages with
 * the same pipeline a signed-in scan runs, and writes the ranking to
 * `server/utils/discovery/example-scans.json`, which the server serves read-only.
 *
 * It needs a GitHub token of your own, in `GITHUB_TOKEN` or `GH_TOKEN`, because every lookup counts
 * against that account's rate limit. A full run scans about 240 repositories, so it takes a few
 * minutes and a noticeable part of an hour's limit; set `PGLITE_DATA_DIR` to a directory to keep the
 * package and repository cache between runs. Name one or more slugs to scan only those, such as
 * `pnpm examples flask`.
 *
 * `pnpm examples` runs this under plain `node`, with `scripts/ts-hooks.mjs` resolving the app's
 * extensionless imports and transpiling its TypeScript.
 *
 * Every contributor is written to the file. The server leaves out the accounts that have turned
 * gifts off when it serves an example, from the live opt-out list.
 */
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { parse as parseToml } from 'smol-toml'
import { createPgliteDatabase } from '../server/utils/database.ts'
import type { Database } from '../server/utils/database.ts'
import { discover } from '../server/utils/discovery/pipeline.ts'
import { createGitHubClient } from '../server/utils/github.ts'
import type { GitHubClient } from '../server/utils/github.ts'
import { readRepoManifests } from '../server/utils/repos.ts'
import { parseSources } from '../shared/utils/discovery/lockfile/index.ts'
import { selectPackages } from '../shared/utils/discovery/lockfile/select.ts'
import type { DiscoverExample } from '../shared/utils/discovery/examples.ts'
import type { DiscoveryRanking } from '../shared/utils/discovery/types.ts'

interface ExampleSpec {
  slug: string
  source: string
  description: string
  /**
   * How many of the repository's packages to scan, direct dependencies first. The whole tree of a
   * large project is thousands of packages and hundreds of repositories, which is more than an
   * example needs.
   */
  limit: number
}

const EXAMPLES: ExampleSpec[] = [
  { slug: 'nuxt', source: 'nuxt/nuxt', description: '60 of the packages the framework is built on.', limit: 60 },
  { slug: 'vue', source: 'vuejs/core', description: '60 of the packages Vue itself is built on.', limit: 60 },
  { slug: 'vite', source: 'vitejs/vite', description: '60 of the packages the build tool runs on.', limit: 60 },
  { slug: 'uv', source: 'astral-sh/uv', description: '60 of the Rust and Python packages a package manager is built with.', limit: 60 },
  { slug: 'flask', source: 'pallets/flask', description: 'Every package a small Python web framework depends on.', limit: 80 },
  { slug: 'next', source: 'vercel/next.js', description: '60 of the packages the React framework is built on.', limit: 60 },
  { slug: 'svelte', source: 'sveltejs/svelte', description: '60 of the packages the compiler and framework are built on.', limit: 60 },
  { slug: 'pnpm', source: 'pnpm/pnpm', description: '60 of the packages the fast, disk-efficient package manager is built on.', limit: 60 },
  { slug: 'satori', source: 'vercel/satori', description: '60 of the packages that turn HTML and CSS into SVG.', limit: 60 },
  { slug: 'turborepo', source: 'vercel/turborepo', description: '60 of the packages the build system is built on.', limit: 60 },
]

const OUTPUT = fileURLToPath(new URL('../server/utils/discovery/example-scans.json', import.meta.url))
const SCAN_BUDGET_MS = 20 * 60_000

function token(): string {
  const value = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN
  if (!value) {
    throw new Error('Set `GITHUB_TOKEN` to a GitHub token of your own before running `pnpm examples`.')
  }
  return value
}

async function scan(spec: ExampleSpec, github: GitHubClient, db: Database): Promise<DiscoverExample> {
  const [owner, name] = spec.source.split('/') as [string, string]
  const manifests = await readRepoManifests(github, owner, name)
  const { packages } = parseSources(manifests, { skipUnsupported: true, parseToml })
  const selected = selectPackages(packages, spec.limit)
  console.log(`${spec.source}: ${selected.length} of ${packages.length} packages, from ${manifests.map(manifest => manifest.name).join(' and ')}`)

  let repoTotal = 0
  let unresolved: string[] = []
  let ranking: DiscoveryRanking | null = null
  const controller = new AbortController()
  for await (const event of discover(selected, {
    db,
    github,
    deadline: Date.now() + SCAN_BUDGET_MS,
    signal: controller.signal,
    hideSponsored: false,
  })) {
    if (event.type === 'resolved') {
      if (event.lookupFailed.length > 0) {
        controller.abort()
        throw new Error(`${spec.source}: ${event.lookupFailed.length} packages could not be looked up in their registry. Try again later.`)
      }
      repoTotal = event.repos
      unresolved = event.unresolved
    }
    else if (event.type === 'ranked') {
      ranking = event.ranking
    }
    else if (event.type === 'stopped') {
      controller.abort()
      throw new Error(`${spec.source}: the scan stopped (${event.reason}). Try again once the rate limit has reset.`)
    }
  }
  if (!ranking) {
    throw new Error(`${spec.source}: the scan finished without a ranking.`)
  }

  const listed = ranking.people.filter(person => person.listed).length
  console.log(`${spec.source}: ${repoTotal} repositories, ${listed} people, ${ranking.projects.length} projects`)

  return {
    slug: spec.slug,
    source: spec.source,
    description: spec.description,
    scannedAt: new Date().toISOString(),
    packages: { total: selected.length, direct: selected.filter(pkg => pkg.direct).length },
    repoTotal,
    unresolved,
    ranking: {
      projects: ranking.projects,
      // A sponsor count adds nothing here, and no other number about a person's money is served.
      people: ranking.people.map(person => ({ ...person, sponsorsCount: null })),
    },
  }
}

const github = createGitHubClient(token())
const db = await createPgliteDatabase()
const requested = process.argv.slice(2)
const specs = requested.length > 0 ? EXAMPLES.filter(spec => requested.includes(spec.slug)) : EXAMPLES
if (specs.length === 0) {
  throw new Error(`No example is called ${requested.join(', ')}. These work: ${EXAMPLES.map(spec => spec.slug).join(', ')}.`)
}
const previous = await readFile(OUTPUT, 'utf8').then(text => (JSON.parse(text) as { examples?: DiscoverExample[] }).examples ?? [], () => [])
const scanned = new Map(previous.map(example => [example.slug, example]))
for (const spec of specs) {
  const started = Date.now()
  scanned.set(spec.slug, await scan(spec, github, db))
  // Written as each scan finishes, so a scan that stops on the rate limit keeps the ones before it.
  const examples = EXAMPLES.flatMap(({ slug }) => scanned.get(slug) ?? [])
  // Written minified: the file is committed and shipped as it is, so its size matters.
  await writeFile(OUTPUT, `${JSON.stringify({ generatedAt: new Date().toISOString(), examples })}\n`)
  console.log(`${spec.source}: scanned in ${Math.round((Date.now() - started) / 1000)}s`)
}
console.log(`Wrote ${specs.length} example scans to ${OUTPUT}`)
process.exit(0)
