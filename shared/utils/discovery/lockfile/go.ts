import { PackageCollector } from './collect'
import type { ParsedManifest } from './types'

function addRequirement(collector: PackageCollector, line: string) {
  const [path, version] = line.split(/\s+/)
  if (path && version?.startsWith('v')) {
    collector.add(path, !/\/\/\s*indirect\b/.test(line))
  }
}

/** Parses a `go.mod`. Requirements marked `// indirect` are not direct. */
export function parseGoMod(text: string): ParsedManifest {
  const collector = new PackageCollector('golang')
  let inRequire = false
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (inRequire) {
      if (line.startsWith(')')) {
        inRequire = false
      }
      else {
        addRequirement(collector, line)
      }
    }
    else if (/^require\s*\($/.test(line)) {
      inRequire = true
    }
    else if (line.startsWith('require ')) {
      addRequirement(collector, line.slice('require '.length))
    }
  }
  return collector.result('go-mod', true)
}
