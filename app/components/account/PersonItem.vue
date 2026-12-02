<script setup lang="ts">
import { avatarSources } from '#shared/utils/avatar'
import { sponsorsUrl } from '#shared/utils/discovery/rank'
import type { RankedPerson } from '#shared/utils/discovery/types'

const props = defineProps<{
  person: RankedPerson
  signedIn: boolean
  /** The Sponsors listing is still being looked up. */
  listingPending?: boolean
  /** A scan is running, so the row keeps its size. */
  steady?: boolean
}>()

const emit = defineEmits<{
  hung: [login: string, id: string, anonymous: boolean]
}>()

const id = useId()
const open = ref(false)
const hung = ref<{ id: string, anonymous: boolean } | null>(null)
const actions = useTemplateRef('actions')
const actionsHeight = ref<number | null>(null)
/** Space is kept for a sponsor link that may still appear. */
const reserved = props.steady && props.listingPending
const showSponsor = computed(() => props.person.hasSponsorsListing || (props.steady && reserved))
/** An ornament is offered only to a known account that takes gifts. */
const canHang = computed(() => props.person.id !== null && props.person.acceptsGifts !== false)
/** Space is kept for the ornament action of an account still being looked up when the row appeared. */
const hangPending = props.steady && props.person.id === null
const reserveHang = computed(() => props.steady && hangPending && !canHang.value)
/** The sponsor link leads the row, unless its space is only kept for a listing that may never come, which goes last so that its absence leaves no gap. */
const actionOrder = computed(() => props.steady && reserved ? ['ornament', 'sponsor'] as const : ['sponsor', 'ornament'] as const)

watch(open, (isOpen) => {
  if (isOpen && props.steady && actionsHeight.value === null) {
    actionsHeight.value = actions.value?.offsetHeight ?? null
  }
})
watch(() => props.steady, (steady) => {
  if (!steady) {
    actionsHeight.value = null
  }
})

const MAX_REPOS_SHOWN = 5
const shownRepos = computed(() => props.person.repos.slice(0, MAX_REPOS_SHOWN))
const moreRepos = computed(() => props.person.repos.length - shownRepos.value.length)

async function onHung(giftId: string, anonymous: boolean) {
  hung.value = { id: giftId, anonymous }
  open.value = false
  emit('hung', props.person.login, giftId, anonymous)
  await nextTick()
  document.getElementById(`${id}-hung`)?.focus()
}
</script>

<template>
  <li class="person frame">
    <img
      v-bind="avatarSources(person.avatarUrl, 48)"
      alt=""
      width="48"
      height="48"
      loading="lazy"
    >
    <div class="details">
      <p class="name">
        <a
          :id="`${id}-name`"
          :href="`https://github.com/${person.login}`"
        >{{ person.login }}</a>
      </p>
      <p
        v-if="person.namedBy.length > 0"
        class="named"
      >
        Named by the project in its funding settings: {{ person.namedBy.join(', ') }}.
      </p>
      <p
        v-if="person.repos.length > 0"
        class="muted"
      >
        Works on {{ shownRepos.join(', ') }}<template v-if="moreRepos > 0">
          and {{ moreRepos }} more
        </template>.
        {{ person.commits === 1 ? '1 commit' : `${person.commits} commits` }} in the last year.
      </p>
      <p
        ref="actions"
        class="actions"
        :style="actionsHeight ? { minHeight: `${actionsHeight}px` } : undefined"
      >
        <template
          v-for="action in actionOrder"
          :key="action"
        >
          <span
            v-if="action === 'sponsor' && showSponsor"
            class="sponsor"
            :class="{ 'sponsor--pending': !person.hasSponsorsListing && listingPending }"
          ><a
            class="button button--primary"
            :class="{ 'sponsor--reserved': !person.hasSponsorsListing }"
            :href="sponsorsUrl(person.login)"
            :aria-label="`Sponsor on GitHub to put a present under the tree: ${person.login}`"
          >Sponsor on GitHub to put a present under the tree</a></span>
          <template v-else-if="action === 'ornament' && signedIn && (canHang || reserveHang)">
            <span
              v-if="hung?.anonymous"
              :id="`${id}-hung`"
              tabindex="-1"
            >
              <template v-if="steady">Anonymous ornament hung for {{ person.login }}.</template>
              <template v-else>
                Your anonymous ornament for {{ person.login }} will appear on the tree within a few hours.
                <NuxtLink to="/me">See it on your page</NuxtLink>
              </template>
            </span>
            <NuxtLink
              v-else-if="hung"
              :id="`${id}-hung`"
              :to="`/gift/${hung.id}`"
            >
              View your ornament for {{ person.login }}
            </NuxtLink>
            <button
              v-else
              type="button"
              class="button"
              :class="{ 'hang--reserved': !canHang }"
              :aria-expanded="open"
              :aria-controls="`${id}-form`"
              @click="open = !open"
            >
              Hang an ornament for {{ person.login }}
            </button>
          </template>
        </template>
      </p>
      <div
        v-if="open"
        :id="`${id}-form`"
      >
        <AccountOrnamentForm
          :to="person.login"
          @hung="onHung"
        />
      </div>
    </div>
  </li>
</template>

<style scoped>
.person {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
  padding: 1rem;
}

.person img {
  flex: none;
  width: 3rem;
  height: 3rem;
  background: var(--color-text-muted);
  outline: var(--unit) solid var(--color-ink);
}

.details {
  display: grid;
  gap: 0.5rem;
  flex: 1;
  min-width: 0;
}

.name {
  font-weight: 700;
  overflow-wrap: anywhere;
}

.named {
  color: var(--color-accent-strong);
}

.muted {
  color: var(--color-text-soft);
}

.sponsor--reserved,
.hang--reserved {
  visibility: hidden;
}

.actions .button {
  text-align: center;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  align-items: center;
  max-width: none;
}

.sponsor {
  position: relative;
  display: flex;
  max-width: 100%;
}

.sponsor--pending::before {
  content: '';
  position: absolute;
  inset: calc(var(--unit) * 2);
  background: var(--color-panel-raised);
  animation: sponsor-pending 1.2s steps(2, jump-none) infinite alternate;
}

@keyframes sponsor-pending {
  to {
    background: var(--color-line);
  }
}

@media (prefers-reduced-motion: reduce) {
  .sponsor--pending::before {
    animation: none;
  }
}
</style>
