<script setup lang="ts">
import type { FoundPerson } from '#shared/utils/account/types'
import { isPersonSearchTerm } from '#shared/utils/account/validation'
import { avatarSources } from '#shared/utils/avatar'
import type { RankedPerson } from '#shared/utils/discovery/types'
import type { ComboboxSearch } from '~/composables/useComboboxSearch'
import { DISCOVER_GIVE } from '~/composables/useDiscoverGive'

const emit = defineEmits<{
  hung: [login: string, id: string, anonymous: boolean]
}>()

const give = inject(DISCOVER_GIVE, null)
const $accountFetch = useAccountFetch()

const root = useTemplateRef<HTMLElement>('root')
const input = useTemplateRef<HTMLInputElement>('input')
const query = ref('')
const chosen = shallowRef<RankedPerson | null>(null)

const normalized = computed(() => query.value.trim().replace(/^@/, ''))

const combobox: ComboboxSearch<FoundPerson> = useComboboxSearch<FoundPerson>({
  root,
  query: () => normalized.value,
  problem: usernameProblem,
  search: (value, signal) => $accountFetch<FoundPerson[]>('/api/account/people/search', { query: { q: value }, signal }),
  announce: ({ value, results: found, error }) => error || countSentence(value, found),
  errorFallback: 'GitHub could not search its accounts.',
  cache: true,
  settled: openOnSettle,
})

const {
  inputId,
  listboxId,
  statusId,
  errorId,
  optionId,
  open,
  activeIndex,
  shown,
  results,
  loading,
  searchError,
  announcement,
  markChoosing,
  navigate,
  onFocusOut,
} = combobox

/** Opens the list for results that arrive while the field has focus, even if it got focus before the page was interactive. */
function openOnSettle(): void {
  if (document.activeElement === input.value) {
    open.value = true
  }
}

function countSentence(value: string, found: FoundPerson[]) {
  if (found.length === 0) {
    return `No GitHub account matches ${value}.`
  }
  return `${found.length} ${found.length === 1 ? 'account matches' : 'accounts match'}. Choose one to thank them.`
}

function usernameProblem(value: string): string {
  if (isPersonSearchTerm(value)) {
    return ''
  }
  return /^[a-z\d]/i.test(value)
    ? 'A username is letters, digits and single hyphens.'
    : 'A username starts with a letter or a digit.'
}

const status = computed(() => {
  if (!normalized.value) {
    return 'Type at least two characters of a username.'
  }
  if (chosen.value?.login === normalized.value) {
    return `Thank ${chosen.value.login} below, or type another username.`
  }
  if (normalized.value.length < 2) {
    return 'Type one more character to search GitHub.'
  }
  if (loading.value) {
    return 'Searching GitHub…'
  }
  if (searchError.value) {
    return ''
  }
  return countSentence(normalized.value, results.value)
})

function choose(person: FoundPerson) {
  markChoosing(person.login)
  query.value = person.login
  chosen.value = toRankedPerson(person)
  if (person.hasSponsorsListing) {
    give?.loadSponsorships()
  }
  open.value = false
  activeIndex.value = -1
  input.value?.focus()
}

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing) {
    return
  }
  if (navigate(event)) {
    return
  }
  if (event.key === 'Enter') {
    event.preventDefault()
    const person = results.value[activeIndex.value] ?? exactMatch()
    if (person) {
      choose(person)
    }
  }
}

/** The only result, or the one whose login is exactly what was typed. */
function exactMatch() {
  const typed = normalized.value.toLowerCase()
  return results.value.find(person => person.login.toLowerCase() === typed)
    ?? (results.value.length === 1 ? results.value[0] : undefined)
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
          :aria-describedby="searchError ? `${statusId} ${errorId}` : statusId"
          :aria-invalid="searchError ? 'true' : undefined"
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
            v-for="(person, index) in results"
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
      <p
        :id="statusId"
        class="hint"
      >
        {{ status }}
      </p>
      <p
        class="visually-hidden"
        role="status"
      >
        {{ announcement }}
      </p>
      <p
        v-if="searchError"
        :id="errorId"
        class="error"
      >
        {{ searchError }}
      </p>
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
