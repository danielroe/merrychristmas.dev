/**
 * `pnpm screenshots` regenerates the images in `.github/assets/` from a fixture dataset, so the
 * README shows the site as it looks now without carrying a day's real sponsorship counts.
 *
 * It builds the site with the fixture gift API, serves that build, and captures the tree page at
 * 1440x900 and the terminal tree that `curl` gets. The dataset is a preset from
 * `server/routes/_fixtures` (`medium` unless one is named on the command line), so the counts in
 * the images only change when the fixtures do.
 */
import { spawn } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import type { Page } from '@playwright/test'
import sharp from 'sharp'
import type { TreeStats } from '../shared/types/gift.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const assets = join(root, '.github/assets')
const size = process.argv[2] ?? 'medium'
const api = `/_fixtures/api/${size}`

const MONO = 'ui-monospace, SF Mono, Menlo, Consolas, DejaVu Sans Mono, monospace'
const BACKGROUND = '#272822'
const FOREGROUND = '#f8f8f2'
const ESCAPE = String.fromCharCode(27)
const SGR = new RegExp(`(${ESCAPE}\\[[\\d;]*m)`)

interface Cell {
  char: string
  fg: string | null
  bg: string | null
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, env, stdio: 'inherit' })
    child.on('error', reject)
    child.on('exit', code => code === 0 ? resolve() : reject(new Error(`${command} exited with code ${code}`)))
  })
}

async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve))
  const address = probe.address()
  await new Promise(resolve => probe.close(resolve))
  return typeof address === 'object' && address ? address.port : 3000
}

/** Splits the tree's ANSI text into one array of coloured cells per line. */
function cells(text: string): Cell[][] {
  const rows: Cell[][] = []
  let row: Cell[] = []
  let fg: string | null = null
  let bg: string | null = null
  for (const part of text.split(SGR)) {
    if (part.charCodeAt(0) === 27) {
      const codes = part.slice(2, -1).split(';').map(Number)
      if (codes[0] === 0) {
        fg = null
        bg = null
      }
      else if (codes[0] === 38 && codes[1] === 2) {
        fg = `rgb(${codes[2]} ${codes[3]} ${codes[4]})`
      }
      else if (codes[0] === 48 && codes[1] === 2) {
        bg = `rgb(${codes[2]} ${codes[3]} ${codes[4]})`
      }
      continue
    }
    for (const char of part) {
      if (char === '\n') {
        rows.push(row)
        row = []
        continue
      }
      row.push({ char, fg, bg })
    }
  }
  if (row.length > 0) rows.push(row)
  return rows
}

async function waitForStats(origin: string): Promise<TreeStats> {
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    const response = await fetch(`${origin}${api}/tree/stats`).catch(() => null)
    if (response?.ok) return await response.json() as TreeStats
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  throw new Error(`${origin} did not answer on ${api}`)
}

async function captureTree(page: Page, origin: string, counts: TreeStats): Promise<void> {
  const name = `${counts.presents.toLocaleString('en-GB')} presents and ${counts.ornaments.toLocaleString('en-GB')} ornaments`
  await page.goto(origin, { waitUntil: 'domcontentloaded' })
  // A page reading the fixtures labels itself as sample data, which the README should not carry.
  await page.addStyleTag({ content: '.home__sample { display: none }' })
  await page.waitForFunction(() => document.fonts.status === 'loaded')
  await page.waitForFunction(
    expected => (document.querySelector('[role=application]')?.getAttribute('aria-label') ?? '').includes(expected),
    name,
  )
  await page.waitForSelector('.home__gathering', { state: 'detached' })
  await sharp(await page.screenshot()).webp({ lossless: true, effort: 6 }).toFile(join(assets, 'tree.webp'))
}

async function captureTerminal(page: Page, origin: string): Promise<void> {
  const tree = await fetch(`${origin}${api}/terminal`).then(response => response.text())
  const prompt = '\x1B[38;2;166;226;46m$\x1B[0m '
  const rows = cells(`\n${prompt}curl -L merrychristmas.dev\n${tree.replace(/\n+$/, '')}\n\n${prompt}`)

  await page.setContent('<canvas id="terminal"></canvas>')
  await page.evaluate(({ rows, mono, background, foreground }) => {
    const scale = 2
    const fontSize = 18
    const lineHeight = 1.4
    const padding = 12
    const canvas = document.querySelector('canvas')!
    const context = canvas.getContext('2d')!
    context.font = `${fontSize}px ${mono}`
    const cellWidth = context.measureText('▀').width
    const cellHeight = fontSize * lineHeight
    const columns = Math.max(...rows.map(row => row.length))
    canvas.width = Math.ceil(columns * cellWidth + padding * 2) * scale
    canvas.height = Math.ceil(rows.length * cellHeight + padding * 2) * scale
    canvas.style.width = `${canvas.width / scale}px`
    canvas.style.height = `${canvas.height / scale}px`
    context.scale(scale, scale)
    context.font = `${fontSize}px ${mono}`
    context.textBaseline = 'middle'
    context.fillStyle = background
    context.fillRect(0, 0, canvas.width / scale, canvas.height / scale)
    for (const [y, row] of rows.entries()) {
      const top = padding + y * cellHeight
      for (const [x, cell] of row.entries()) {
        const left = padding + x * cellWidth
        if (cell.bg) {
          context.fillStyle = cell.bg
          context.fillRect(left, top, cellWidth, cellHeight)
        }
        if (cell.char === '▀') {
          context.fillStyle = cell.fg ?? foreground
          context.fillRect(left, top, cellWidth, cellHeight / 2)
        }
        else if (cell.char !== ' ') {
          context.fillStyle = cell.fg ?? foreground
          context.fillText(cell.char, left, top + cellHeight / 2)
        }
      }
    }
  }, { rows, mono: MONO, background: BACKGROUND, foreground: FOREGROUND })

  await writeFile(join(assets, 'terminal.png'), await page.locator('canvas').screenshot())
}

async function main(): Promise<void> {
  await mkdir(assets, { recursive: true })
  const env = { ...process.env, NUXT_PUBLIC_GIFTS_API_BASE: api }

  console.log(`Building with ${api}`)
  await run(join(root, 'node_modules/.bin/nuxt'), ['build'], env)

  const port = await freePort()
  const origin = `http://127.0.0.1:${port}`
  console.log(`Serving ${origin}`)
  const server = spawn(process.execPath, [join(root, '.output/server/index.mjs')], {
    cwd: root,
    env: { ...env, NUXT_FIXTURES: '1', NUXT_APP_SECRET: 'screenshots-are-not-signed-screenshots', HOST: '127.0.0.1', PORT: String(port) },
    stdio: 'inherit',
  })

  const browser = await chromium.launch()
  try {
    const counts = await waitForStats(origin)
    console.log(`${counts.presents} presents and ${counts.ornaments} ornaments from the fixtures`)
    await captureTree(await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }), origin, counts)
    await captureTerminal(await browser.newPage(), origin)
    console.log('Wrote .github/assets/tree.webp and .github/assets/terminal.png')
  }
  finally {
    await browser.close()
    server.kill()
  }
}

main().catch((error: unknown) => {
  console.error(error)
  process.exit(1)
})
