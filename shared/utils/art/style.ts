import { pixelRenderer } from './pixel/renderer'
import { pixelTheme } from './pixel/theme'
import type { ArtRenderer, SiteTheme } from './renderer'

/** The visual style in use. Swap these two to change how the site, the tree and every gift look. */
export const artRenderer: ArtRenderer = pixelRenderer
export const siteTheme: SiteTheme = pixelTheme
