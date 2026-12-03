import { PackageCollector } from './collect'
import type { ParsedManifest } from './types'

const INDIRECT_RE = /^\s*indirect\b/
const WHITESPACE_RE = /\s+/

/**
 * Parses a `go.mod`. Requirements marked `// indirect` are not direct, and a `replace` directive
 * swaps a requirement for the module that replaces it, or drops it for a local directory.
 */
export function parseGoMod(text: string): ParsedManifest {
  const requirements: Requirement[] = []
  const replacements: Replacement[] = []
  let block: string | null = null
  for (const raw of text.split(/\r?\n/)) {
    const { comment, tokens } = readLine(raw)
    if (tokens.length === 0) {
      continue
    }
    if (block !== null && tokens[0] === ')') {
      block = null
      continue
    }
    const [first = '', ...rest] = tokens
    if (block === null && rest.length === 1 && rest[0] === '(') {
      block = first
      continue
    }
    const verb = block ?? first
    const args = block === null ? rest : tokens
    if (verb === 'require') {
      addRequirement(requirements, args, comment)
    }
    else if (verb === 'replace') {
      addReplacement(replacements, args)
    }
  }

  const collector = new PackageCollector('golang')
  for (const { path, version, direct } of requirements) {
    const replacement = findReplacement(replacements, path, version)
    if (replacement === undefined) {
      collector.add(path, direct)
    }
    else if (replacement.to !== null) {
      collector.add(replacement.to, direct)
    }
  }
  return collector.result('go-mod', true)
}

/** The tokens of a line and the comment after them. Go allows tabs and `//` comments anywhere. */
function readLine(raw: string): { comment: string, tokens: string[] } {
  const commentStart = raw.indexOf('//')
  const code = commentStart === -1 ? raw : raw.slice(0, commentStart)
  const comment = commentStart === -1 ? '' : raw.slice(commentStart + 2)
  const tokens = code.trim().split(WHITESPACE_RE).filter(Boolean).map(token => token.replace(/^"(.*)"$/, '$1'))
  return { comment, tokens }
}

function addRequirement(requirements: Requirement[], [path, version]: string[], comment: string) {
  if (path && version?.startsWith('v')) {
    requirements.push({ path, version, direct: !INDIRECT_RE.test(comment) })
  }
}

/** Reads `old [version] => new [version]`. A replacement without a version is a local directory. */
function addReplacement(replacements: Replacement[], args: string[]) {
  const arrow = args.indexOf('=>')
  const from = args[0]
  if (arrow < 1 || arrow > 2 || from === undefined) {
    return
  }
  const to = args[arrow + 1]
  const hasVersion = args[arrow + 2]?.startsWith('v') === true
  replacements.push({ from, version: arrow === 2 ? args[1] : undefined, to: to !== undefined && hasVersion ? to : null })
}

/** The replacement for a requirement: one for its exact version wins over one for every version. */
function findReplacement(replacements: Replacement[], path: string, version: string): Replacement | undefined {
  return replacements.find(replacement => replacement.from === path && replacement.version === version)
    ?? replacements.find(replacement => replacement.from === path && replacement.version === undefined)
}

interface Requirement {
  direct: boolean
  path: string
  version: string
}

interface Replacement {
  from: string
  /** Null when the module is replaced by a local directory. */
  to: string | null
  version: string | undefined
}
