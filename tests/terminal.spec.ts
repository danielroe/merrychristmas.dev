import { expect, test } from '@nuxt/test-utils/playwright'
import { api, fakeGitHubServer, signIn } from './support/fake-github'

const server = fakeGitHubServer('terminal')
test.use({ nuxt: server.nuxt })
test.describe.configure({ mode: 'serial' })

const ESC = String.fromCharCode(27)
const ESCAPE = new RegExp(`${ESC}\\[[\\d;]*m`, 'g')
const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
const VARY = 'User-Agent, Accept, Sec-Fetch-Mode, Sec-Fetch-Dest'

const commandLine = {
  curl: { 'user-agent': 'curl/8.11.1', 'accept': '*/*' },
  wget: { 'user-agent': 'Wget/1.25.0', 'accept': '*/*' },
  HTTPie: { 'user-agent': 'HTTPie/3.2.4', 'accept': 'application/json, */*;q=0.5' },
}

const pageClients = {
  'a browser': { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36', 'accept': BROWSER_ACCEPT, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' },
  'Googlebot': { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'accept': BROWSER_ACCEPT },
  'the Bluesky preview fetcher': { 'user-agent': 'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)', 'accept': '*/*' },
  'the X preview fetcher': { 'user-agent': 'Twitterbot/1.0', 'accept': '*/*' },
  'the Slack preview fetcher': { 'user-agent': 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'accept': '*/*' },
  'the Discord preview fetcher': { 'user-agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'accept': '*/*' },
}

test('hangs an ornament for the counts to show', async ({ page }) => {
  await signIn(page, 'bob')
  expect((await api(page, 'POST', '/api/account/ornaments', { to: 'maintainer-one', message: 'thanks', anonymous: false })).status).toBe(201)
})

for (const [name, headers] of Object.entries(commandLine)) {
  test(`${name} gets the tree as coloured text with the live counts`, async ({ request }) => {
    const response = await request.get('/', { headers })
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toBe('text/plain; charset=utf-8')
    expect(response.headers().vary).toBe(VARY)
    expect(response.headers()['cache-control']).toBe('private, no-store')
    const text = await response.text()
    expect(text).toContain(`${ESC}[38;2;`)
    expect(text.replace(ESCAPE, '').replace(/\s*\n\s*/g, ' · ')).toMatch(/0 new sponsorships this Christmas · 0 sponsorships in all · 1 thank-you · [\d.,]+ (m|ft) tall/)
    expect(text).toContain('merrychristmas.dev')
  })
}

test('?plain gives the text without colour codes', async ({ request }) => {
  const response = await request.get('/?plain', { headers: commandLine.curl })
  expect(response.headers()['content-type']).toBe('text/plain; charset=utf-8')
  const text = await response.text()
  expect(text).not.toContain(ESC)
  expect(text).toContain('1 thank-you')
})

for (const [name, headers] of Object.entries(pageClients)) {
  test(`${name} gets the page`, async ({ request }) => {
    const response = await request.get('/', { headers })
    expect(response.status()).toBe(200)
    expect(response.headers()['content-type']).toMatch(/^text\/html/)
    expect(response.headers().vary).toBe(VARY)
    expect(response.headers()['cache-control']).toBe('private, no-store')
    expect(await response.text()).toContain('<h1')
  })
}

test('other paths serve command-line clients as usual', async ({ request }) => {
  const response = await request.get('/gifts', { headers: commandLine.curl })
  expect(response.headers()['content-type']).toMatch(/^text\/html/)
})
