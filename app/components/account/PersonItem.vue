<script setup lang="ts">
import { avatarSources } from '#shared/utils/avatar'
import { sponsorsUrl } from '#shared/utils/discovery/rank'
import type { RankedPerson } from '#shared/utils/discovery/types'
import { DISCOVER_GIVE } from '~/composables/useDiscoverGive'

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
const give = inject(DISCOVER_GIVE, null)
const open = ref(false)
const hung = ref<{ id: string, anonymous: boolean } | null>(null)
const actions = useTemplateRef('actions')
const actionsHeight = ref<number | null>(null)
/** Space is kept for a sponsor link that may still appear. */
const reserved = props.steady && props.listingPending
const showSponsor = computed(() => props.person.hasSponsorsListing || (props.steady && reserved))
/** A present needs a known account that takes gifts and a way to open the giving dialog. */
const canGive = computed(() => !!give && props.signedIn && props.person.acceptsGifts !== false)
const given = computed(() => give?.phaseOf(props.person.id) === 'placed')

function openGive(event: MouseEvent) {
  const { id, login, type, avatarUrl } = props.person
  if (id === null || !props.person.hasSponsorsListing) return
  give?.open({ id, login, type, avatarUrl }, event.currentTarget as HTMLElement)
}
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

const MAX_REPOS_SHOWN = 3
const shownRepos = computed(() => props.person.repos.slice(0, MAX_REPOS_SHOWN))
const moreRepos = computed(() => props.person.repos.length - shownRepos.value.length)

/**
 * How far the action labels are shortened to fit on one line, the login then left to the accessible
 * name: 0 keeps both whole, 1 shortens the ornament action, 2 shortens both.
 */
const shortened = ref(0)
const giveLabel = computed(() => given.value ? `Your present for ${props.person.login}` : `Give a present to ${props.person.login}`)

function fits(element: HTMLElement, level: number) {
  for (const rest of element.querySelectorAll<HTMLElement>('.label-rest')) {
    const hidden = level === 2 || (level === 1 && !!rest.closest('.hang'))
    rest.style.display = hidden ? 'none' : 'inline'
  }
  const wraps = [...element.querySelectorAll<HTMLElement>('.label')].some(label => label.offsetHeight > Number.parseFloat(getComputedStyle(label).lineHeight) * 1.5)
  const style = getComputedStyle(element)
  if (wraps || style.flexWrap !== 'nowrap') return !wraps
  const items = [...element.children] as HTMLElement[]
  const needed = items.reduce((sum, item) => sum + item.offsetWidth, 0) + Math.max(0, items.length - 1) * (Number.parseFloat(style.columnGap) || 0)
  return needed <= element.clientWidth + 1
}

function measure() {
  const element = actions.value
  if (!element) return
  let level = 0
  while (level < 2 && !fits(element, level)) level++
  for (const rest of element.querySelectorAll<HTMLElement>('.label-rest')) rest.style.display = ''
  shortened.value = level
}

let observer: ResizeObserver | undefined
onMounted(() => {
  measure()
  observer = new ResizeObserver(() => measure())
  if (actions.value) observer.observe(actions.value)
})
onBeforeUnmount(() => observer?.disconnect())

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
    <div class="person__body">
      <img
        v-bind="avatarSources(person.avatarUrl, 64)"
        class="avatar"
        alt=""
        width="64"
        height="64"
        loading="lazy"
      >
      <div class="who">
        <p class="name">
          <a
            :id="`${id}-name`"
            :href="`https://github.com/${person.login}`"
          >{{ person.login }}</a>
        </p>
        <p
          v-if="person.commits > 0"
          class="commits"
        >
          <span class="commits__count">{{ person.commits }}</span> {{ person.commits === 1 ? 'commit' : 'commits' }} in the last year
        </p>
      </div>
      <div class="details">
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
          Contributed to <span class="repos">{{ shownRepos.join(', ') }}</span>{{ moreRepos > 0 ? ` and ${moreRepos} more` : '' }}.
        </p>
      </div>
      <p
        ref="actions"
        class="actions"
        :class="{ 'actions--short-ornament': shortened >= 1, 'actions--short-all': shortened === 2 }"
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
          ><button
            v-if="canGive"
            type="button"
            class="button"
            :class="{ 'sponsor--reserved': !person.hasSponsorsListing, 'button--primary': !given, 'sponsor--given': given }"
            aria-haspopup="dialog"
            :aria-label="shortened === 2 ? giveLabel : undefined"
            @click="openGive"
          ><TreeStatIcon icon="present" /><span class="label">{{ given ? 'Your present' : 'Give a present' }}<span class="label-rest">{{ given ? ' for ' : ' to ' }}{{ person.login }}</span></span></button><a
            v-else
            class="button"
            :class="{ 'sponsor--reserved': !person.hasSponsorsListing }"
            :href="sponsorsUrl(person.login)"
          >Sponsor {{ person.login }} on GitHub</a></span>
          <template v-else-if="action === 'ornament' && signedIn && (canHang || reserveHang)">
            <span
              v-if="hung?.anonymous"
              :id="`${id}-hung`"
              class="hung"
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
              class="button hang"
              :class="{ 'hang--reserved': !canHang }"
              :aria-expanded="open"
              :aria-controls="`${id}-form`"
              :aria-label="shortened >= 1 ? `Hang an ornament for ${person.login}` : undefined"
              @click="open = !open"
            >
              <TreeStatIcon icon="ornament" />
              <span class="label">Hang an ornament<span class="label-rest"> for {{ person.login }}</span></span>
            </button>
          </template>
        </template>
      </p>
      <div
        v-if="open"
        :id="`${id}-form`"
        class="form"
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
  container-type: inline-size;
  padding: 0.75rem 1rem;
}

.person__body {
  display: grid;
  grid-template-columns: 2.75rem minmax(0, 1fr);
  gap: 0.5rem 1rem;
  align-items: center;
}

.details {
  grid-column: 1 / -1;
}

.avatar {
  width: 2.75rem;
  height: 2.75rem;
  margin: calc(var(--unit) * 2);
  background: var(--color-text-muted);
  outline: var(--unit) solid var(--color-ink);
  box-shadow: 0 0 0 calc(var(--unit) * 2) var(--color-line);
}

.who,
.details {
  display: grid;
  gap: 0.125rem;
  min-width: 0;
}

.name {
  font-size: 1.1875rem;
  font-weight: 700;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.name a {
  color: var(--color-text);
  text-decoration-color: var(--color-line);
}

.name a:hover {
  color: var(--color-accent-strong);
  text-decoration-color: currentcolor;
}

.commits {
  color: var(--color-text-soft);
  font-size: 0.9375rem;
}

.commits__count {
  color: var(--color-accent-strong);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.named {
  color: var(--color-accent-strong);
  font-size: 0.9375rem;
}

.muted {
  color: var(--color-text-soft);
  font-size: 0.9375rem;
  overflow-wrap: anywhere;
}

.repos {
  color: var(--color-text);
}

.actions,
.form {
  grid-column: 1 / -1;
}

.sponsor--reserved,
.hang--reserved {
  visibility: hidden;
}

.actions .button {
  text-align: center;
}

.actions .button :deep(.tree-stat-icon) {
  width: auto;
  height: auto;
}

.actions--short-ornament .hang .label-rest,
.actions--short-all .label-rest {
  display: none;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  align-items: center;
  max-width: none;
}

.hung {
  min-width: 0;
}

@container (width >= 44rem) {
  .person__body {
    grid-template-columns: 3.5rem minmax(0, 1fr) auto;
    align-items: start;
  }

  .avatar {
    grid-row: span 2;
    width: 3.5rem;
    height: 3.5rem;
  }

  .details {
    grid-column: 2;
  }

  .actions {
    grid-column: 3;
    grid-row: 1 / span 2;
    flex-wrap: nowrap;
    align-self: center;
    justify-content: flex-end;
    max-width: min(40rem, 55cqi);
  }

  .actions > :deep(*) {
    flex: none;
  }

  .actions > .hung {
    flex: 0 1 auto;
  }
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
