import { isRecord, PackageCollector, splitDescriptor } from './collect'
import type { ParsedManifest } from './types'

/** `bun.lock` is JSON with trailing commas. */
export function parseJsonWithTrailingCommas(text: string): unknown {
  let output = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    if (inString) {
      output += char
      if (char === '\\') {
        output += text[++i] ?? ''
      }
      else if (char === '"') {
        inString = false
      }
      continue
    }
    if (char === '"') {
      inString = true
    }
    else if (char === ',') {
      let next = i + 1
      while (next < text.length && /\s/.test(text[next]!)) {
        next++
      }
      if (text[next] === '}' || text[next] === ']') {
        continue
      }
    }
    output += char
  }
  return JSON.parse(output)
}

export function parseBunLock(json: unknown): ParsedManifest {
  const collector = new PackageCollector()
  if (!isRecord(json)) {
    return collector.result('bun', false)
  }
  if (isRecord(json.workspaces)) {
    for (const workspace of Object.values(json.workspaces)) {
      if (isRecord(workspace) && typeof workspace.name === 'string') {
        collector.exclude(workspace.name)
      }
      collector.addDependencyFields(workspace, true)
    }
  }
  if (isRecord(json.packages)) {
    for (const entry of Object.values(json.packages)) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string') {
        continue
      }
      const [name, version] = splitDescriptor(entry[0])
      if (version.startsWith('workspace:')) {
        collector.exclude(name)
        continue
      }
      if (!version.startsWith('file:') && !version.startsWith('link:')) {
        collector.add(name, false)
      }
    }
  }
  return collector.result('bun', true)
}
