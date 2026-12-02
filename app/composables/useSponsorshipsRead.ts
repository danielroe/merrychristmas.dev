import { createSponsorshipsRead } from '~/utils/sponsorships-read'
import type { SponsorshipsRead } from '~/utils/sponsorships-read'

const READ = Symbol('account-sponsorships-read')

/** The last read of the signed-in user's sponsorships in this app, from `/me` or the giving dialog. */
export function useSponsorshipsRead(): SponsorshipsRead {
  const app = useNuxtApp() as ReturnType<typeof useNuxtApp> & { [READ]?: SponsorshipsRead }
  return app[READ] ??= createSponsorshipsRead()
}
