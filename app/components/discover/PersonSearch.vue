<script setup lang="ts">
import type { FoundPerson } from '#shared/utils/account/types'
import { avatarSources } from '#shared/utils/avatar'
import type { RankedPerson } from '#shared/utils/discovery/types'
import { DISCOVER_GIVE } from '~/composables/useDiscoverGive'

const emit = defineEmits<{
  hung: [login: string, id: string, anonymous: boolean]
}>()

const SEARCH_DELAY_MS = 250

const give = inject(DISCOVER_GIVE, null)

const id = useId()
const inputId = `${id}-input`
const listboxId = `${id}-options`
const statusId = `${id}-status`
const root = useTemplateRef<HTMLElement>('root')
const input = useTemplateRef<HTMLInputElement>('input')
const query = ref('')
const open = ref(false)
const activeIndex = ref(-1)
const options = shallowRef<FoundPerson[]>([])
const searching = ref(false)
const error = ref('')
const chosen = shallowRef<RankedPerson | null>(null)
/** Results by lowercased query, so typing back over a query asks GitHub only once. */
const cache = new Map<string, FoundPerson[]>()
let controller: AbortController | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let sequence = 0
let selecting = false

const normalized = computed(() => query.value.trim().replace(/^@/, ''))
const shown = computed(() => open.value && options.value.length > 0)

const status = computed(() => {
  if (!normalized.value) return 'Type at least two characters of a username.'
  if (chosen.value?.login === normalized.value) return `Thank ${chosen.value.login} below, or type another username.`
  if (normalized.value.length < 2) return 'Type one more character to search GitHub.'
  if (searching.value) return 'Searching GitHub…'
  if (error.value) return ''
  const found = options.value.length
  if (found === 0) return `No GitHub account matches ${normalized.value}.`
  return `${found} ${found === 1 ? 'account matches' : 'accounts match'}. Choose one to thank them.`
})

function optionId(index: number) {
  return `${id}-option-${index}`
}

function cancelSearch() {
  clearTimeout(timer)
  timer = undefined
  controller?.abort()
  controller = undefined
  sequence++
}

async function search(value: string) {
  const current = ++sequence
  controller = new AbortController()
  try {
    const found = await $fetch<FoundPerson[]>('/api/account/people/search', {
      query: { q: value },
      signal: controller.signal,
    })
    cache.set(value.toLowerCase(), found)
    if (current === sequence) showOptions(found)
  }
  catch (caught) {
    if (current !== sequence || (caught as Error).name === 'AbortError') return
    options.value = []
    error.value = useAccountErrorMessage(caught, 'GitHub could not search its accounts.')
  }
  finally {
    if (current === sequence) searching.value = false
  }
}

watch(normalized, (value) => {
  cancelSearch()
  error.value = ''
  activeIndex.value = -1
  if (selecting) {
    selecting = false
    return
  }
  const cached = cache.get(value.toLowerCase())
  if (cached) {
    showOptions(cached)
    searching.value = false
    return
  }
  options.value = []
  searching.value = value.length >= 2
  if (value.length >= 2) timer = setTimeout(() => void search(value), SEARCH_DELAY_MS)
})

/** Opens the list for results that arrive while the field has focus, even if it got focus before the page was interactive. */
function showOptions(found: FoundPerson[]) {
  options.value = found
  if (document.activeElement === input.value) open.value = true
}

watch(activeIndex, async (index) => {
  if (index < 0) return
  await nextTick()
  document.getElementById(optionId(index))?.scrollIntoView({ block: 'nearest' })
})

onScopeDispose(cancelSearch)

function onPointerDown(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) open.value = false
}

function onFocusOut(event: FocusEvent) {
  const next = event.relatedTarget
  if (next instanceof Node && root.value?.contains(next)) return
  open.value = false
}

onMounted(() => document.addEventListener('pointerdown', onPointerDown, { capture: true }))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onPointerDown, { capture: true }))

function choose(person: FoundPerson) {
  selecting = person.login !== normalized.value
  query.value = person.login
  chosen.value = toRankedPerson(person)
  if (person.hasSponsorsListing) give?.loadSponsorships()
  open.value = false
  activeIndex.value = -1
  input.value?.focus()
}

function move(delta: number) {
  const count = options.value.length
  if (count === 0) return
  open.value = true
  activeIndex.value = activeIndex.value < 0
    ? (delta > 0 ? 0 : count - 1)
    : (activeIndex.value + delta + count) % count
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    move(1)
  }
  else if (event.key === 'ArrowUp') {
    event.preventDefault()
    move(-1)
  }
  else if (event.key === 'Home' && activeIndex.value >= 0) {
    event.preventDefault()
    activeIndex.value = 0
  }
  else if (event.key === 'End' && activeIndex.value >= 0) {
    event.preventDefault()
    activeIndex.value = options.value.length - 1
  }
  else if (event.key === 'Enter') {
    event.preventDefault()
    const person = options.value[activeIndex.value] ?? exactMatch()
    if (person) choose(person)
  }
  else if (event.key === 'Escape' && open.value) {
    event.preventDefault()
    open.value = false
    activeIndex.value = -1
  }
}

/** The only result, or the one whose login is exactly what was typed. */
function exactMatch() {
  const typed = normalized.value.toLowerCase()
  return options.value.find(person => person.login.toLowerCase() === typed)
    ?? (options.value.length === 1 ? options.value[0] : undefined)
}

function onInput() {
  open.value = true
  activeIndex.value = -1
}

function toRankedPerson(person: FoundPerson): RankedPerson {
  return { ...person, commits: 0, repos: [], listedRepos: [], listed: true, namedBy: [], direct: false }
}
</script>

<template>
  <div
    ref="root"
    class="person-search"
    @focusout="onFocusOut"
  >
    <div
      class="person-search__form"
      role="search"
      aria-label="Search people"
    >
      <label :for="inputId">GitHub username</label>
      <p
        :id="statusId"
        class="hint"
        role="status"
      >
        {{ status }}
      </p>
      <p
        v-if="error"
        class="error"
        role="alert"
      >
        {{ error }}
      </p>
      <div class="person-search__field">
        <input
          :id="inputId"
          ref="input"
          v-model="query"
          type="text"
          name="person"
          maxlength="40"
          role="combobox"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          :aria-expanded="shown"
          :aria-controls="listboxId"
          :aria-activedescendant="shown && activeIndex >= 0 ? optionId(activeIndex) : undefined"
          :aria-describedby="statusId"
          autocomplete="off"
          autocorrect="off"
          autocapitalize="none"
          spellcheck="false"
          enterkeyhint="go"
          data-1p-ignore
          data-bwignore
          data-lpignore="true"
          @focus="open = true"
          @input="onInput"
          @keydown="onKeydown"
        >
        <ul
          v-show="shown"
          :id="listboxId"
          class="person-search__list"
          role="listbox"
          aria-label="GitHub accounts"
        >
          <li
            v-for="(person, index) in options"
            :id="optionId(index)"
            :key="person.id"
            role="option"
            :aria-selected="index === activeIndex"
            class="person-search__option"
            @mousedown.prevent
            @click="choose(person)"
          >
            <img
              v-bind="avatarSources(person.avatarUrl, 32)"
              class="person-search__avatar"
              alt=""
              width="32"
              height="32"
            >
            <span class="person-search__login">{{ person.login }}</span>
            <span
              v-if="person.type === 'Organization'"
              class="person-search__tag"
            > organisation</span>
            <span
              v-if="person.hasSponsorsListing"
              class="person-search__tag"
            > sponsorable</span>
          </li>
        </ul>
      </div>
    </div>
    <ul
      v-if="chosen"
      class="person-search__chosen"
      aria-label="Chosen person"
    >
      <AccountPersonItem
        :key="chosen.login"
        :person="chosen"
        signed-in
        @hung="(...args) => emit('hung', ...args)"
      />
    </ul>
  </div>
</template>

<style scoped>
.person-search,
.person-search__form {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.5rem;
  min-width: 0;
}

.person-search {
  gap: 1rem;
}

.person-search__form label {
  font-weight: 700;
}

.person-search__field {
  min-width: 0;
  max-width: 32rem;
}

input {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.375rem 0.75rem;
  border: 2px solid var(--color-text-muted);
  border-radius: 0;
  background: var(--color-page);
  color: var(--color-text);
  font: inherit;
  font-size: max(1rem, 1em);
}

input:focus-visible {
  outline-offset: 0;
  border-color: var(--color-accent-strong);
}

.hint {
  color: var(--color-text-muted);
  font-size: 0.875rem;
}

.error {
  font-weight: 700;
}

.person-search__list {
  max-height: 20rem;
  margin: 0.25rem 0 0;
  padding: 0.25rem;
  overflow-y: auto;
  border: calc(var(--unit) * 2) solid var(--color-text-muted);
  background: var(--color-panel);
  list-style: none;
}

.person-search__option {
  display: flex;
  gap: 0.75rem;
  align-items: center;
  min-height: 2.75rem;
  padding: 0.375rem 0.75rem;
  cursor: pointer;
}

.person-search__option:hover,
.person-search__option[aria-selected='true'] {
  background: var(--color-accent);
  color: var(--color-ink);
}

.person-search__avatar {
  flex: none;
  width: 2rem;
  height: 2rem;
  background: var(--color-text-muted);
}

.person-search__login {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.person-search__tag {
  flex: none;
  padding-inline: 0.375rem;
  border: 1px solid currentColor;
  font-size: 0.75rem;
}

.person-search__chosen {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
