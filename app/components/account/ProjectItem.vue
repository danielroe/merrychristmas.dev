<script setup lang="ts">
import { discoverSignInHref } from '#shared/utils/account/sign-in'
import { sponsorsUrl } from '#shared/utils/discovery/rank'
import type { RankedPerson, RankedProject } from '#shared/utils/discovery/types'
import { DISCOVER_GIVE } from '~/composables/useDiscoverGive'

const props = defineProps<{
  project: RankedProject
  people: RankedPerson[]
  signedIn: boolean
}>()

const emit = defineEmits<{
  hung: [login: string, id: string, anonymous: boolean]
}>()

const id = useId()
const route = useRoute()
const showOthers = ref(false)
const give = inject(DISCOVER_GIVE, null)

/**
 * Each account the project names, with the person to give a present to through the dialog, or the
 * sign-in link that returns to this example, when the row can offer one.
 */
const named = computed(() => props.project.sponsorLogins.map((login) => {
  const person = props.people.find(p => p.login.toLowerCase() === login.toLowerCase())
  const giftable = give && props.signedIn && person && person.id !== null && person.hasSponsorsListing && person.acceptsGifts !== false ? person : null
  const signIn = !props.signedIn && !!person && person.id !== null && person.hasSponsorsListing && person.acceptsGifts !== false
  return { login, giftable, signIn }
}))
const signInTo = computed(() => discoverSignInHref(route.query.example))

function openGive(person: RankedPerson, event: MouseEvent) {
  give?.open({ id: person.id!, login: person.login, type: person.type, avatarUrl: person.avatarUrl }, event.currentTarget as HTMLElement)
}

const PLATFORM_NAMES: Record<string, string> = {
  BUY_ME_A_COFFEE: 'Buy Me a Coffee',
  COMMUNITY_BRIDGE: 'LFX Mentorship',
  CUSTOM: 'its own page',
  ISSUEHUNT: 'IssueHunt',
  KO_FI: 'Ko-fi',
  LFX_CROWDFUNDING: 'LFX Crowdfunding',
  LIBERAPAY: 'Liberapay',
  OPEN_COLLECTIVE: 'Open Collective',
  PATREON: 'Patreon',
  POLAR: 'Polar',
  TIDELIFT: 'Tidelift',
  THANKS_DEV: 'thanks.dev',
}

const STATUS_TEXT: Record<string, string> = {
  'empty': 'GitHub reports no commits in the last year.',
  'not-found': 'This repository is not public on GitHub.',
  'pending': 'GitHub is still counting contributors. Scan again later to see them.',
  'error': 'GitHub could not list contributors for this repository.',
}

const others = computed(() => {
  const byLogin = new Map(props.people.map(person => [person.login.toLowerCase(), person]))
  return props.project.otherContributors.flatMap((login) => {
    const person = byLogin.get(login.toLowerCase())
    return person ? [person] : []
  })
})

function platformName(platform: string) {
  return PLATFORM_NAMES[platform] ?? platform.toLowerCase().replaceAll('_', ' ')
}
</script>

<template>
  <li class="project frame">
    <p class="repo">
      <a :href="`https://github.com/${project.repo}`"><strong>{{ project.repo }}</strong></a>
      <template v-if="project.direct">
        (direct dependency)
      </template>
    </p>
    <p class="muted">
      Packages: {{ project.packages.join(', ') }}.
    </p>
    <ul
      v-if="project.sponsorLogins.length > 0 || project.otherFunding.length > 0"
      class="funding"
    >
      <li
        v-for="account in named"
        :key="account.login"
      >
        <button
          v-if="account.giftable"
          type="button"
          class="link"
          aria-haspopup="dialog"
          @click="openGive(account.giftable, $event)"
        >
          Give a present to {{ account.login }}
        </button><a
          v-else-if="account.signIn"
          :href="signInTo"
          :aria-label="`Sign in to give a present to ${account.login}`"
        >Give a present to {{ account.login }}</a><a
          v-else
          :href="sponsorsUrl(account.login)"
        >Sponsor {{ account.login }} on GitHub</a>, named by the project
      </li>
      <li
        v-for="link in project.otherFunding"
        :key="link.url"
      >
        <a :href="link.url">Fund {{ project.repo }} on {{ platformName(link.platform) }}</a>
      </li>
    </ul>
    <p v-if="project.status !== 'ok'">
      {{ STATUS_TEXT[project.status] }}
    </p>
    <template v-else>
      <p v-if="project.contributors.length > 0">
        Active contributors: {{ project.contributors.join(', ') }}.
      </p>
      <p v-if="project.truncated">
        GitHub lists at most 100 contributors, so some may be missing.
      </p>
      <template v-if="others.length > 0">
        <p>
          <button
            type="button"
            class="button"
            :aria-expanded="showOthers"
            :aria-controls="`${id}-others`"
            @click="showOthers = !showOthers"
          >
            {{ others.length === 1 ? '1 more contributor' : `${others.length} more contributors` }} to {{ project.repo }}
          </button>
        </p>
        <ul
          v-show="showOthers"
          :id="`${id}-others`"
          class="others"
        >
          <template v-if="showOthers">
            <AccountPersonItem
              v-for="person in others"
              :key="person.login"
              :person="person"
              :signed-in="signedIn"
              @hung="(login, giftId, anonymous) => emit('hung', login, giftId, anonymous)"
            />
          </template>
        </ul>
      </template>
    </template>
  </li>
</template>

<style scoped>
.project {
  display: grid;
  gap: 0.5rem;
  padding: 1rem;
  overflow-wrap: anywhere;
}

.muted {
  color: var(--color-text-soft);
}

.funding {
  display: grid;
  gap: 0.25rem;
  margin: 0;
  padding-inline-start: 1.25rem;
  list-style: square;
}

.funding ::marker {
  color: var(--color-accent);
}

.button {
  justify-self: start;
}

.link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--color-accent-strong);
  font: inherit;
  text-decoration: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 0.2em;
  cursor: pointer;
}

.link:hover {
  color: var(--color-text);
}

.others {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}

.others > :deep(.person) {
  padding: 0.75rem 0 0;
  border: 0;
  border-image: none;
  border-top: 2px solid var(--color-line);
  background: none;
}
</style>
