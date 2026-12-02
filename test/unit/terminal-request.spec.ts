import { describe, expect, it } from 'vitest'
import { isCommandLineClient } from '../../server/utils/terminal'

const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'

describe('isCommandLineClient', () => {
  it.each([
    ['curl', { 'user-agent': 'curl/8.11.1', 'accept': '*/*' }],
    ['wget', { 'user-agent': 'Wget/1.25.0', 'accept': '*/*' }],
    ['wget2', { 'user-agent': 'wget2/2.2.0', 'accept': '*/*' }],
    ['HTTPie', { 'user-agent': 'HTTPie/3.2.4', 'accept': 'application/json, */*;q=0.5' }],
    ['xh', { 'user-agent': 'xh/0.23.1', 'accept': '*/*' }],
  ])('gives %s the text', (_name, headers) => {
    expect(isCommandLineClient(new Headers(headers))).toBe(true)
  })

  it.each([
    ['Chrome', { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36', 'accept': BROWSER_ACCEPT, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' }],
    ['Firefox', { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0', 'accept': BROWSER_ACCEPT }],
    ['Googlebot', { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'accept': BROWSER_ACCEPT }],
    ['Bingbot', { 'user-agent': 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)', 'accept': '*/*' }],
    ['the Bluesky preview fetcher', { 'user-agent': 'Mozilla/5.0 (compatible; Bluesky Cardyb/1.1; +mailto:support@bsky.app)', 'accept': '*/*' }],
    ['the X preview fetcher', { 'user-agent': 'Twitterbot/1.0', 'accept': '*/*' }],
    ['the Slack preview fetcher', { 'user-agent': 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)', 'accept': '*/*' }],
    ['the Discord preview fetcher', { 'user-agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)', 'accept': '*/*' }],
    ['the Facebook preview fetcher', { 'user-agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)', 'accept': '*/*' }],
    ['curl asking for HTML', { 'user-agent': 'curl/8.11.1', 'accept': 'text/html' }],
    ['a browser claiming to be curl', { 'user-agent': 'curl/8.11.1', 'accept': '*/*', 'sec-fetch-mode': 'navigate' }],
    ['a page fetch claiming to be curl', { 'user-agent': 'curl/8.11.1', 'accept': '*/*', 'sec-fetch-dest': 'empty' }],
    ['a user agent that only mentions curl', { 'user-agent': 'Mozilla/5.0 curl/8.11.1', 'accept': '*/*' }],
    ['no user agent', { accept: '*/*' }],
  ])('gives %s the page', (_name, headers) => {
    expect(isCommandLineClient(new Headers(headers))).toBe(false)
  })
})
