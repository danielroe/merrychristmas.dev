# merrychristmas.dev

Merry Christmas and much love!

Sign in with GitHub, and you can place GitHub sponsorships as pixel-art presents under a tree, or thank-yous as ornaments.

![The merrychristmas.dev home page: a pixel-art Christmas tree hung with ornaments on a snowy night, presents piled under it, a Make a gift button, and a panel counting 328 new sponsorships this Christmas, 2,000 sponsorships in all, 1,000 thank-yous and a tree 8.7 m tall.](.github/assets/tree.webp)

## Setup

```bash
pnpm install
cp .env.example .env
pnpm dev
```

The development server starts on `http://localhost:3000`. If you want to sign-in, you'll need to create a GitHub OAuth app.

## Environment variables

| Variable | Needed | What it does |
| --- | --- | --- |
| `NUXT_APP_SECRET` | In production | Signs share image URLs and scan cards, and seals sign-in sessions. Generate one with `openssl rand -base64 32`. |
| `NUXT_GIFT_ID_SECRET` | In production | Keys every gift's public ID. Never change it once gifts exist, or every gift's ID and link changes. |
| `NUXT_OAUTH_GITHUB_CLIENT_ID` | For sign-in | The GitHub OAuth app's client ID. |
| `NUXT_OAUTH_GITHUB_CLIENT_SECRET` | For sign-in | The GitHub OAuth app's client secret. |
| `DATABASE_URL` | On Vercel | Postgres (Neon). When unset, an in-process PGlite database is used, which is empty on every start. |
| `PGLITE_DATA_DIR` | No | A directory for the in-process PGlite database, so a restart keeps it. The browser tests use it to start each server with a migrated database. |
| `NUXT_TOTALS_ACCOUNT_IDS` | No | GitHub account IDs, separated by commas, that may read the sponsorship totals at `/api/account/totals` and on `/me`. |
| `NUXT_PUBLIC_CUSTOM_MESSAGES` | No | Set to `true` to let senders write their own ornament message. Turning it off hides every one of them again, and the tree shows each ornament's preset instead. |
| `NUXT_ADMIN_ACCOUNT_IDS` | No | GitHub account IDs, separated by commas, that may review, hide and ban ornament messages at `/admin`. |
| `AI_GATEWAY_API_KEY` | No | Authenticates the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway) decision model that checks each message. On Vercel, the deployment's OIDC token is used when this is unset. |
| `DISCOVER_MAX_SCANS` | No | How many dependency scans the site runs at once, across every instance. Defaults to 20. |
| `NUXT_PUBLIC_REMOVAL_CONTACT` | No | The address for removal requests on the privacy page. Defaults to `daniel@roe.dev`. |
| `NUXT_PUBLIC_GIFTS_API_BASE` | No | Development only: points the tree at a fixture dataset instead of `/api`. |

## Ornament messages

With `NUXT_PUBLIC_CUSTOM_MESSAGES=true`, a sender can write an ornament message of their own, of up to 100 characters. It is only accepted when:

- the ornament is not anonymous
- the message has no links or mentions
- the sender's GitHub account is at least 30 days old and not banned
- `baseten/elephant-1` is at least 90% sure the message is a sincere, kind thank-you

If the model can't be reached, the message is refused. Admins can hide any message, or ban its sender, at `/admin`. Banning a sender hides every message they wrote.

The OAuth app requests the `read:user` scope. Its callback URL is `<site>/auth/github`, and GitHub accepts a localhost callback on any port. Turn on `Expire user access tokens` in the app's settings, which is what gives the site a refresh token to renew a sign-in with once its access token runs out.

## Data

Postgres is migrated during the build, and requires `DATABASE_URL` to be set. The server will check to make sure every migration has been applied on the first query.

After changing `server/database/schema.ts`, run:

```bash
pnpm db:generate
```

> [!NOTE]
> `/api/gifts`, `/api/gifts/:id` and `/api/senders/:login` will reflect a change at once, but `/api/tree` may be cached for up to 15 seconds.

## Example scans

`/discover` shows a visitor who has not signed in a few example scans, so they can see what a scan finds before they hand over a GitHub account. The examples are committed data, not live scans: nothing is looked up for a signed-out visitor.

To refresh them, run the scan with your own GitHub token:

```bash
GITHUB_TOKEN=$(gh auth token) pnpm examples
```

Each example reads the lockfile and manifest at the root of a repository through GitHub, then runs the same scan a signed-in visitor would. The script writes `server/utils/discovery/example-scans.json`, which the server serves read-only, so commit it. Name slugs to scan only those, such as `pnpm examples flask`.

The script runs under plain `node`: `scripts/ts-hooks.mjs`, registered with `--import`, resolves the app's extensionless imports and transpiles its TypeScript with the TypeScript already in `devDependencies`. There is no build step and no extra dependency.

A run scans a few hundred repositories, and every lookup counts against your own GitHub rate limit, so it takes a few minutes. Set `PGLITE_DATA_DIR` to a directory to keep the package and repository cache between runs, and rerun a single slug if a scan stops on the limit.

Accounts that have turned gifts off are filtered out when an example is served, from the live opt-out list, not when the file is written.

## Tree scene

The tree, the gift list and the gift pages read the gift API from `/api`, but in development you can point it at generated fixtures if you want:

```bash
NUXT_PUBLIC_GIFTS_API_BASE=/_fixtures/api/medium pnpm dev
```

The size is `empty`, `one`, `small`, `medium`, `large` (50,000 presents and 20,000 ornaments), `<presents>x<ornaments>`, or `<presents>x<ornaments>x<new>` to set how many presents are new this Christmas.

A signed-in visitor sees a toast when gifts arrived for them since their last visit. To look at it without signing in, add `?arrivals=<presents>x<ornaments>` to any page in development, such as `/?arrivals=3x1`.

To measure frame times with the large dataset:

```bash
TREE_PERF=1 pnpm exec playwright test tests/perf.spec.ts
```

## Terminal tree

If you curl the site, you'll get the live tree. 🎄

```bash
curl -L merrychristmas.dev
curl -L 'merrychristmas.dev/?plain'  # without colour codes
```

![A terminal after running curl -L merrychristmas.dev: the tree drawn in coloured block characters, presents piled under it, and the counts of sponsorships and thank-yous below.](.github/assets/terminal.png)

## Testing

```bash
pnpm lint          # eslint
pnpm test:types    # vue-tsc
pnpm test:unit     # vitest, node environment
pnpm test:nuxt     # vitest, nuxt environment in a browser
pnpm test:browser  # playwright
```

`test:nuxt` and `test:browser` need Chromium to be installed with `pnpm exec playwright install chromium chromium-headless-shell`. The browser tests use a fake GitHub and an in-process database, so network access isn't required.

The browser tests build the app once per run, then start a server of its own for each test file, over a migrated copy of the PGlite directory and with the environment that file needs.

Browser snapshots are (re)generated on Linux, which you can do via Docker locally:

```bash
pnpm test:browser:update
```

`pnpm screenshots` regenerates the README images in `.github/assets/` from the fixture dataset, so they show the current site without carrying a day's real counts. Pass a preset size to use another dataset, such as `pnpm screenshots small`.

## Deploying

```bash
pnpm build     # build for production
pnpm preview   # preview the production build locally
pnpm generate  # check that every page prerenders; the site itself needs a server
```

## License

Made with ❤️

Published under [MIT License](./LICENCE).
