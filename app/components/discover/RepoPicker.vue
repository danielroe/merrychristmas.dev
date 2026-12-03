<script setup lang="ts">
import type { AccountRepo } from '#shared/utils/account/types'
import type { ComboboxSearch } from '~/composables/useComboboxSearch'

const props = defineProps<{
  repos: AccountRepo[]
  loading: boolean
  /** Whether pages of the visitor's repositories after the first are still on their way. */
  loadingMore: boolean
  /** A message to show when the visitor's repositories could not be listed. */
  reposError: string
  busy: boolean
}>()

const emit = defineEmits<{
  scan: [repo: string]
}>()

const MAX_OPTIONS = 10
const $accountFetch = useAccountFetch()

interface PickerOption {
  key: string
  mine: boolean
}

const query = defineModel<string>({ default: '' })
const root = useTemplateRef<HTMLFormElement>('root')
const input = useTemplateRef<HTMLInputElement>('input')
const error = ref('')

function fullName(repo: AccountRepo) {
  return `${repo.owner}/${repo.name}`
}

const normalized = computed(() => query.value.trim())
const lowered = computed(() => normalized.value.toLowerCase())

const myMatches = computed(() => props.repos.filter(repo => !lowered.value || fullName(repo).toLowerCase().includes(lowered.value)))

const combobox: ComboboxSearch<AccountRepo> = useComboboxSearch<AccountRepo>({
  root,
  query: () => normalized.value,
  count: () => options.value.length,
  search: (value, signal) => $accountFetch<AccountRepo[]>('/api/account/repos/search', { query: { q: value }, signal }),
  announce: announceSettled,
  errorFallback: 'GitHub could not search its repositories.',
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
  loading: searching,
  searchError,
  announcement,
  markChoosing,
  navigate,
  onFocusOut,
} = combobox

const otherMatches = computed<string[]>(() => {
  if (lowered.value.length < 2) {
    return []
  }
  const mine = new Set(myMatches.value.map(fullName).map(name => name.toLowerCase()))
  return combobox.results.value.map(fullName).filter(name => !mine.has(name.toLowerCase()))
})

const options = computed<PickerOption[]>(() => [
  ...myMatches.value.map(repo => ({ key: fullName(repo), mine: true })),
  ...otherMatches.value.map(key => ({ key, mine: false })),
].slice(0, MAX_OPTIONS))

const typedRepo = computed(() => {
  const value = normalized.value
  if (!/^[\w.-]+\/[\w.-]+$/.test(value)) {
    return ''
  }
  return options.value.some(option => option.key.toLowerCase() === lowered.value) ? '' : value
})

watch(options, () => {
  if (activeIndex.value >= options.value.length) {
    activeIndex.value = -1
  }
})

/** The sentence for a search that has settled, which is also the visible hint. */
function announceSettled(): string {
  return status.value
}

const status = computed<string>(() => {
  if (props.loading) {
    return 'Loading the repositories you can access…'
  }
  const own = props.repos.length
  if (!normalized.value) {
    if (props.loadingMore) {
      return own === 0
        ? 'Loading the repositories you can access… Type to search all of GitHub.'
        : `Loading the repositories you can access… ${own} so far. Type to search all of GitHub.`
    }
    return own === 0
      ? 'No repositories you can access. Type a name to search all of GitHub.'
      : `${own} ${own === 1 ? 'repository' : 'repositories'} you can access. Type to search all of GitHub.`
  }
  const mine = myMatches.value.length
  const mineText = `${mine} of your ${own} ${own === 1 ? 'repository' : 'repositories'} ${mine === 1 ? 'matches' : 'match'}.`
  if (normalized.value.length < 2) {
    return `${mineText} Type one more character to search all of GitHub.`
  }
  if (searching.value) {
    return `${mineText} Searching all of GitHub…`
  }
  if (searchError.value) {
    return `${mineText} ${searchError.value}`
  }
  const others = otherMatches.value.length
  return `${mineText} ${others} other public ${others === 1 ? 'repository' : 'repositories'} found.`
})

function select(option: PickerOption) {
  markChoosing(option.key)
  query.value = option.key
  open.value = false
  activeIndex.value = -1
  error.value = ''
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
    const option = options.value[activeIndex.value]
    if (shown.value && option) {
      event.preventDefault()
      select(option)
    }
  }
}

function onInput() {
  open.value = true
  activeIndex.value = -1
  error.value = ''
}

function submit() {
  if (props.busy) {
    return
  }
  error.value = ''
  const value = normalized.value
  if (!value) {
    error.value = 'Choose a repository first.'
    open.value = true
    input.value?.focus()
    return
  }
  const active = options.value[activeIndex.value]
  if (shown.value && active) {
    markChoosing(active.key)
    query.value = active.key
    emit('scan', active.key)
    return
  }
  if (/^[\w.-]+\/[\w.-]+$/.test(value)) {
    emit('scan', value)
    return
  }
  const only = options.value[0]
  if (options.value.length === 1 && only) {
    markChoosing(only.key)
    query.value = only.key
    emit('scan', only.key)
    return
  }
  error.value = options.value.length > 0
    ? 'Choose one of the matching repositories, or type a full owner/name.'
    : 'Type a repository as owner/name.'
  open.value = true
  input.value?.focus()
}
</script>

<template>
  <form
    ref="root"
    class="picker"
    role="search"
    aria-label="Search repositories"
    @submit.prevent="submit"
    @focusout="onFocusOut"
  >
    <label :for="inputId">Repository</label>
    <div class="picker__field">
      <input
        :id="inputId"
        ref="input"
        v-model="query"
        type="text"
        name="repo"
        maxlength="100"
        role="combobox"
        aria-autocomplete="list"
        aria-haspopup="listbox"
        :aria-expanded="shown"
        :aria-controls="listboxId"
        :aria-activedescendant="shown && activeIndex >= 0 ? optionId(activeIndex) : undefined"
        :aria-describedby="error ? `${statusId} ${errorId}` : statusId"
        :aria-invalid="error ? 'true' : undefined"
        autocomplete="off"
        autocorrect="off"
        autocapitalize="none"
        spellcheck="false"
        enterkeyhint="go"
        @focus="open = true"
        @input="onInput"
        @keydown="onKeydown"
      >
      <ul
        v-show="shown"
        :id="listboxId"
        class="picker__list"
        role="listbox"
        aria-label="Repositories"
      >
        <li
          v-for="(option, index) in options"
          :id="optionId(index)"
          :key="option.key"
          role="option"
          :aria-selected="index === activeIndex"
          class="picker__option"
          @mousedown.prevent
          @click="select(option)"
        >
          <span>{{ option.key }}</span>
          <span
            v-if="option.mine"
            class="picker__tag"
          > yours</span>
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
      v-if="error"
      :id="errorId"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="typedRepo"
      class="hint"
    >
      Press Enter to scan {{ typedRepo }}.
    </p>
    <p
      v-if="props.reposError"
      class="error"
      role="alert"
    >
      {{ props.reposError }}
    </p>
    <p>
      <button
        type="submit"
        class="button button--primary"
        :aria-disabled="busy ? 'true' : undefined"
      >
        {{ busy ? 'Reading the repository…' : 'Scan this repository' }}
      </button>
    </p>
  </form>
</template>

<style scoped>
.picker {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.5rem;
  min-width: 0;
}

.picker label {
  font-weight: 700;
}

.hint {
  color: var(--color-text-muted);
  font-size: 0.875rem;
}

.error {
  font-weight: 700;
}

.picker__field {
  min-width: 0;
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

.picker__list {
  max-height: 18rem;
  margin: 0.25rem 0 0;
  padding: 0.25rem;
  overflow-y: auto;
  border: calc(var(--unit) * 2) solid var(--color-text-muted);
  background: var(--color-panel);
  list-style: none;
}

.picker__option {
  display: flex;
  gap: 1rem;
  align-items: baseline;
  justify-content: space-between;
  min-height: 2.75rem;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
}

.picker__option:hover,
.picker__option[aria-selected='true'] {
  background: var(--color-accent);
  color: var(--color-ink);
}

.picker__tag {
  flex: none;
  padding-inline: 0.375rem;
  border: 1px solid currentColor;
  font-size: 0.75rem;
}
</style>
