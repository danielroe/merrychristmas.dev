import type { Ecosystem } from '../ecosystems'

export type ManifestFormat
  = | 'pnpm' | 'npm' | 'yarn-classic' | 'yarn-berry' | 'bun' | 'package-json'
    | 'cargo' | 'uv' | 'poetry' | 'pyproject' | 'requirements' | 'gemfile' | 'go-mod' | 'composer' | 'composer-json'

export interface ParsedPackage {
  ecosystem: Ecosystem
  name: string
  direct: boolean
}

export interface ParsedManifest {
  format: ManifestFormat
  packages: ParsedPackage[]
  /** Whether the file marks which packages are direct dependencies. */
  knowsDirect: boolean
}
