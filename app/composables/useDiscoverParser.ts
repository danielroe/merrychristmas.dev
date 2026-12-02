import type * as Lockfile from '#shared/utils/discovery/lockfile'
import type { ParsedManifest, ParsedPackage } from '#shared/utils/discovery/lockfile/types'

export interface DiscoverParseRequest {
  /** A `File` is read inside the worker, so its text never passes through the page. */
  sources: { name: string, content: string | Blob }[]
}

/** What the page needs to know about each file. */
export type ManifestSummary = Omit<ParsedManifest, 'packages'>

/**
 * The packages travel as one string of names and one byte per package, because copying tens of
 * thousands of small objects out of the worker would hold up the page.
 */
export type DiscoverParseResponse
  = | { ok: true, manifests: ManifestSummary[], names: string, direct: Uint8Array }
    | { ok: false, parseError: boolean, message: string }

/** Thrown for a file that is not a supported format, with the file's name in the message. */
export class DiscoverParseError extends Error {
  override readonly name = 'ManifestParseError'
}

/** Parses the sources and packs the result for `postMessage`. Runs in the worker, or on the page as a fallback. */
export async function parseAndPack(request: DiscoverParseRequest, { ManifestParseError, parseSources }: typeof Lockfile): Promise<DiscoverParseResponse> {
  try {
    const sources = await Promise.all(request.sources.map(async source => ({
      name: source.name,
      content: typeof source.content === 'string' ? source.content : await source.content.text(),
    })))
    const { manifests, packages } = parseSources(sources)
    return {
      ok: true,
      manifests: manifests.map(({ format, knowsDirect }) => ({ format, knowsDirect })),
      names: packages.map(p => p.name).join('\n'),
      direct: Uint8Array.from(packages, p => Number(p.direct)),
    }
  }
  catch (error) {
    return { ok: false, parseError: error instanceof ManifestParseError, message: error instanceof Error ? error.message : String(error) }
  }
}

async function parseOnPage(request: DiscoverParseRequest): Promise<DiscoverParseResponse> {
  return await parseAndPack(request, await import('#shared/utils/discovery/lockfile'))
}

function parseInWorker(request: DiscoverParseRequest): Promise<DiscoverParseResponse> | null {
  let worker: Worker
  try {
    worker = new Worker(new URL('./useDiscoverParser.worker.ts', import.meta.url), { type: 'module' })
  }
  catch {
    return null
  }
  return new Promise<DiscoverParseResponse>((resolve) => {
    worker.addEventListener('message', (event: MessageEvent<DiscoverParseResponse>) => {
      worker.terminate()
      resolve(event.data)
    })
    worker.addEventListener('error', (event) => {
      event.preventDefault()
      worker.terminate()
      resolve(parseOnPage(request))
    })
    worker.postMessage(request)
  })
}

/**
 * Reads the packages from lockfiles and `package.json` files in a web worker, so a large file
 * does not hold up the page, or on the main thread when a worker cannot start.
 *
 * @throws {DiscoverParseError} for a file that is not a supported format.
 */
export async function parseDiscoverSources(request: DiscoverParseRequest): Promise<{ manifests: ManifestSummary[], packages: ParsedPackage[] }> {
  const result = await ((typeof Worker === 'undefined' ? null : parseInWorker(request)) ?? parseOnPage(request))
  if (!result.ok) {
    throw result.parseError ? new DiscoverParseError(result.message) : new Error(result.message)
  }
  const names = result.names ? result.names.split('\n') : []
  return { manifests: result.manifests, packages: names.map((name, i) => ({ name, direct: result.direct[i] === 1 })) }
}
