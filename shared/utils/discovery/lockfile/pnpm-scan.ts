/**
 * Reads the parts of a `pnpm-lock.yaml` that discovery needs with a line scan: the lockfile
 * version, the importers, the top-level dependency fields, and each package key with its `name`.
 * They come out as the same values a YAML parser gives for them. Returns `null` as soon as the
 * file uses anything beyond the plain block style pnpm writes, so the caller can fall back to a
 * full YAML parser.
 */

class Unsupported extends Error {}

/** How many levels below each top-level key are kept. */
const KEPT_LEVELS: Record<string, number> = {
  lockfileVersion: 0,
  importers: 4,
  packages: 2,
  dependencies: 2,
  devDependencies: 2,
  optionalDependencies: 2,
  peerDependencies: 2,
}
const NUMBER = /^[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?$/
const OTHER_TYPES = /^(?:~|null|Null|NULL|true|True|TRUE|false|False|FALSE|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN)|0x[\da-fA-F]+|0o[0-7]+)$/
const INDICATORS = '{[]}&*!|>%@`?,#\'"'

function unquoteSingle(text: string): string {
  const inner = text.slice(1, -1)
  if (text.length < 2 || !text.endsWith('\'') || /'/.test(inner.replaceAll('\'\'', ''))) {
    throw new Unsupported()
  }
  return inner.replaceAll('\'\'', '\'')
}

function unquoteDouble(text: string): string {
  const inner = text.slice(1, -1)
  if (text.length < 2 || !text.endsWith('"') || /["\\]/.test(inner)) {
    throw new Unsupported()
  }
  return inner
}

/** A scalar value as the YAML core schema reads it, for the forms pnpm writes. */
function scalar(text: string): unknown {
  if (text === '') {
    return null
  }
  if (text[0] === '\'') {
    return unquoteSingle(text)
  }
  if (text[0] === '"') {
    return unquoteDouble(text)
  }
  if (text === '{}') {
    return {}
  }
  if (text === '[]') {
    return []
  }
  if (INDICATORS.includes(text[0]!) || text.startsWith('- ') || text === '-' || text.includes(' #') || text.includes(': ') || text.endsWith(':')) {
    throw new Unsupported()
  }
  if (NUMBER.test(text)) {
    return Number(text)
  }
  if (OTHER_TYPES.test(text)) {
    throw new Unsupported()
  }
  return text
}

/** Checks the value of a key that is not kept is one the scan can step over. */
function skippable(text: string) {
  if (text === '' || text[0] === '\'' || text[0] === '"') {
    return
  }
  if ('&*!|>'.includes(text[0]!) || text.includes(' #')) {
    throw new Unsupported()
  }
  if ((text[0] === '{' && !text.endsWith('}')) || (text[0] === '[' && !text.endsWith(']'))) {
    throw new Unsupported()
  }
}

/** Splits the content of a mapping line into its key and what follows the `:`. */
function splitLine(content: string): [key: string, rest: string] {
  let key: string
  let end: number
  const quote = content[0]
  if (quote === '\'' || quote === '"') {
    let i = 1
    while (i < content.length && !(content[i] === quote && !(quote === '\'' && content[i + 1] === '\''))) {
      i += quote === '\'' && content[i] === '\'' ? 2 : 1
    }
    end = i + 1
    key = quote === '\'' ? unquoteSingle(content.slice(0, end)) : unquoteDouble(content.slice(0, end))
    if (content[end] !== ':') {
      throw new Unsupported()
    }
  }
  else {
    const match = /:(?: |$)/.exec(content)
    if (!match) {
      throw new Unsupported()
    }
    end = match.index
    key = content.slice(0, end)
    if (key === '<<' || INDICATORS.includes(key[0]!) || key.startsWith('- ') || key === '-' || key.includes(' #')) {
      throw new Unsupported()
    }
  }
  const rest = content.slice(end + 1)
  if (rest !== '' && rest[0] !== ' ') {
    throw new Unsupported()
  }
  return [key, rest.trim()]
}

interface Frame {
  indent: number
  /** The mapping the frame's lines go into, created when the first of them arrives. */
  mapping: () => Record<string, unknown>
  /** How many levels below this one are kept, or -1 when the lines below are skipped. */
  levels: number
  /** Only a `name` line is kept below this one, as for a package entry. */
  nameOnly: boolean
  /** The frames opened below this one keep only their `name` line, as under `packages`. */
  entries: boolean
  /** The key that opened the frame has a scalar value, so nothing may be nested under it. */
  scalar: boolean
}

const SKIPPED = { levels: -1, nameOnly: false, entries: false, scalar: false }

function scanDocument(lines: string[]): Record<string, unknown> {
  const document: Record<string, unknown> = {}
  const stack: Frame[] = [{ indent: -2, mapping: () => document, levels: Infinity, nameOnly: false, entries: false, scalar: false }]

  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line === '' || /^ *#/.test(line)) {
      continue
    }
    if (line.includes('\t')) {
      throw new Unsupported()
    }
    const indent = line.length - line.trimStart().length
    while (indent <= stack.at(-1)!.indent) {
      stack.pop()
    }
    const parent = stack.at(-1)!
    if (parent.scalar) {
      throw new Unsupported()
    }
    if (parent.levels < 0) {
      continue
    }
    if (indent !== parent.indent + 2) {
      throw new Unsupported()
    }
    const content = line.slice(indent)
    const [key, rest] = splitLine(content)
    const top = stack.length === 1
    const kept = top ? key in KEPT_LEVELS : parent.levels > 0 && (!parent.nameOnly || key === 'name')
    const into = parent.mapping()
    if (!kept) {
      skippable(rest)
      stack.push({ indent, mapping: () => ({}), ...SKIPPED })
      continue
    }
    if (Object.hasOwn(into, key)) {
      throw new Unsupported()
    }
    if (rest !== '') {
      into[key] = scalar(rest)
      stack.push({ indent, mapping: () => ({}), ...SKIPPED, scalar: true })
      continue
    }
    into[key] = null
    let child: Record<string, unknown> | undefined
    stack.push({
      indent,
      mapping: () => (child ??= (into[key] = {}) as Record<string, unknown>),
      levels: top ? KEPT_LEVELS[key]! : parent.levels - 1,
      nameOnly: parent.entries,
      entries: top && key === 'packages',
      scalar: false,
    })
  }
  return document
}

/** The documents of a `pnpm-lock.yaml` as far as discovery reads them, or `null` when the file needs a full YAML parser. */
export function scanPnpmLock(text: string): Record<string, unknown>[] | null {
  const documents: string[][] = [[]]
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (line.startsWith('---') || line.startsWith('...') || line.startsWith('%')) {
      if (line.trimEnd() !== '---') {
        return null
      }
      documents.push([])
      continue
    }
    documents.at(-1)!.push(line)
  }
  try {
    return documents.filter(lines => lines.some(line => line.trim() !== '' && !/^ *#/.test(line))).map(scanDocument)
  }
  catch (error) {
    if (error instanceof Unsupported) {
      return null
    }
    throw error
  }
}
