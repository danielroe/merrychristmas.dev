export type ManifestFormat = 'pnpm' | 'npm' | 'yarn-classic' | 'yarn-berry' | 'bun' | 'package-json'

export interface ParsedPackage {
  name: string
  direct: boolean
}

export interface ParsedManifest {
  format: ManifestFormat
  packages: ParsedPackage[]
  /** Whether the file marks which packages are direct dependencies. */
  knowsDirect: boolean
}
