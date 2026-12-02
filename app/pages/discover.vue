<script setup lang="ts">
import type { AccountRepo, RepoManifest } from '#shared/utils/account/types'
import { selectPackages } from '#shared/utils/discovery/lockfile/select'
import type { ParsedPackage } from '#shared/utils/discovery/lockfile/types'
import { MAX_SCAN_PACKAGES } from '#shared/utils/discovery/types'
import type { DiscoverParseRequest, ManifestSummary } from '~/composables/useDiscoverParser'

definePageMeta({ keepalive: true })
useSeoMeta({ title: 'Discover who you depend on' })
useHead({ noscript: [{ innerHTML: '<style>.noscript-note{display:block!important}</style>' }] })

const PAGE_SIZE = 50
/** The longest list that animates its rows into ranked order when it settles. A longer one moves them at once. */
const ANIMATED_SETTLE_ROWS = 100

const route = useRoute()
const { loggedIn } = useUserSession()
const { data: repos, error: reposError } = useFetch<AccountRepo[]>('/api/account/repos', {
  key: 'account-repos',
  server: false,
  immediate: loggedIn.value,
  watch: [loggedIn],
  default: () => [],
})

const message = ref('')
const selectedRepo = ref('')
const repoQuery = ref('')
const repoNames = computed(() => repos.value.map(repo => `${repo.owner}/${repo.name}`))
const matchingRepos = computed(() => {
  const query = repoQuery.value.trim().toLowerCase()
  return query ? repoNames.value.filter(name => name.toLowerCase().includes(query)) : repoNames.value
})

watch(matchingRepos, (matches) => {
  if (repoQuery.value.trim() && !matches.includes(selectedRepo.value)) {
    selectedRepo.value = matches[0] ?? ''
  }
})
const pasted = ref('')
const files = useTemplateRef('files')
const sourceError = ref('')
const reading = ref(false)
const manifests = shallowRef<ManifestSummary[]>([])
const packages = shallowRef<ParsedPackage[]>([])
const shownPeople = ref(PAGE_SIZE)
const packagesHeading = useTemplateRef('packagesHeading')

const scan = useDiscoverScan()
const list = useDiscoverList(scan)
const results = useTemplateRef('results')
const peopleList = useTemplateRef<{ $el: HTMLElement }>('peopleList')
const peopleElement = computed(() => peopleList.value?.$el)
const ended = computed(() => scan.state.value === 'done' || scan.state.value === 'failed')
const steady = computed(() => !list.settled.value)
const announcement = ref('')
let announcedAt = 0
let announcedQuarter = 0

const selected = computed(() => selectPackages(packages.value, MAX_SCAN_PACKAGES))
const directCount = computed(() => packages.value.filter(p => p.direct).length)
const onlyPackageJson = computed(() => manifests.value.length > 0 && manifests.value.every(m => m.format === 'package-json'))
const missingDirect = computed(() => manifests.value.length > 0 && manifests.value.every(m => !m.knowsDirect))
const listedPeople = computed(() => list.people.value)
const animatedSettle = computed(() => Math.min(listedPeople.value.length, shownPeople.value) <= ANIMATED_SETTLE_ROWS)
const scannedCount = computed(() => scan.repos.value.length)
const stopMessage = computed(() => {
  const stopped = scan.stopped.value
  if (stopped?.reason === 'rate-limit') {
    const time = formatTime(stopped.resetAt)
    return `Your GitHub rate limit is nearly used up, so the scan stopped.${time ? ` It resets at ${time}.` : ''} Results found so far are below, and a later scan reuses them.`
  }
  if (stopped?.reason === 'time-limit') {
    return 'The scan took too long and stopped. Scan again to continue: repositories already scanned are not looked up again.'
  }
  if (stopped?.reason === 'replaced') {
    return 'A newer scan from your account took over, so this one stopped.'
  }
  if (stopped?.reason === 'error' || scan.state.value === 'failed') {
    return scan.failure.value ?? 'Something went wrong during the scan. Results found so far are below.'
  }
  return ''
})
/** Every message the progress area can show, laid over each other so it keeps the height of the longest. */
const PROGRESS_NOTES = [
  'Listed in the order they were found. They are ranked when the scan finishes.',
  'Your GitHub rate limit is nearly used up, so the scan stopped. It resets at 00:00. Results found so far are below, and a later scan reuses them.',
  'The scan took too long and stopped. Scan again to continue: repositories already scanned are not looked up again.',
  'A newer scan from your account took over, so this one stopped.',
  'Something went wrong during the scan. Results found so far are below.',
]

function announce(text: string) {
  announcement.value = text
  announcedAt = performance.now()
}

function finishedMessage() {
  const people = scan.ranking.value.people.filter(p => p.listed).length
  const projects = scan.ranking.value.projects.length
  return scan.stopped.value || scan.state.value === 'failed'
    ? `The scan stopped early. ${people} people and ${projects} projects found so far.`
    : `Scan finished: ${people} people and ${projects} projects.`
}

function settleAnchor(): HTMLElement | null {
  const section = results.value
  const people = peopleElement.value
  if (!section) {
    return null
  }
  const active = document.activeElement
  if (active instanceof HTMLElement && section.contains(active) && !people?.contains(active)) {
    return active
  }
  for (const child of section.querySelectorAll(':scope > :not(.visually-hidden)')) {
    if (child instanceof HTMLElement && child.getBoundingClientRect().bottom > 0) {
      return child
    }
  }
  return null
}

async function settle() {
  const anchor = settleAnchor()
  const before = anchor?.getBoundingClientRect().top
  list.settle()
  if (scan.state.value === 'done' || scan.repos.value.length > 0) {
    message.value = finishedMessage()
  }
  await nextTick()
  if (anchor?.isConnected && before !== undefined) {
    window.scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: 'instant' })
  }
}

const settling = useDiscoverSettle(peopleElement, ended, () => void settle())

watch(scannedCount, (count) => {
  const total = scan.repoTotal.value
  if (scan.state.value !== 'scanning' || total === 0) {
    return
  }
  const quarter = Math.floor((count / total) * 4)
  if (quarter > announcedQuarter && quarter < 4 && performance.now() - announcedAt >= 15_000) {
    announcedQuarter = quarter
    announce(`Scanned ${count} of ${total} repositories.`)
  }
})

async function useParsed(sources: DiscoverParseRequest['sources'], source: string) {
  const parsed = await parseDiscoverSources({ sources })
  manifests.value = parsed.manifests
  packages.value = parsed.packages
  if (packages.value.length === 0) {
    sourceError.value = 'No packages were found in that file.'
    return
  }
  message.value = `Found ${packages.value.length} packages in ${source}.`
  await nextTick()
  packagesHeading.value?.focus()
}

async function readRepo() {
  sourceError.value = ''
  const [owner, name] = selectedRepo.value.split('/')
  if (!owner || !name) {
    sourceError.value = 'Choose one of your repositories first.'
    return
  }
  reading.value = true
  try {
    const found = await $fetch<RepoManifest[]>(`/api/account/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/manifests`)
    await useParsed(found, `${owner}/${name}`)
  }
  catch (error) {
    sourceError.value = error instanceof Error && error.name === 'ManifestParseError'
      ? error.message
      : useAccountErrorMessage(error, 'That repository could not be read.')
  }
  finally {
    reading.value = false
  }
}

async function readPasted() {
  sourceError.value = ''
  const texts: DiscoverParseRequest['sources'] = []
  for (const file of files.value?.files ?? []) {
    texts.push({ name: file.name, content: file })
  }
  if (pasted.value.trim()) {
    texts.push({ name: 'The pasted text', content: pasted.value })
  }
  if (texts.length === 0) {
    sourceError.value = 'Paste a lockfile or package.json, or choose a file.'
    return
  }
  reading.value = true
  try {
    await useParsed(texts, texts.length === 1 ? texts[0]!.name : `${texts.length} files`)
  }
  catch (error) {
    sourceError.value = (error as Error).message
  }
  finally {
    reading.value = false
  }
}

async function startScan() {
  shownPeople.value = PAGE_SIZE
  announcedQuarter = 0
  announcedAt = performance.now()
  announcement.value = ''
  message.value = `Scanning ${selected.value.length} packages. This can take a minute or two.`
  await scan.start(selected.value)
}

watch(() => scan.state.value, (state) => {
  if (state === 'failed' && scan.repos.value.length === 0) {
    message.value = scan.failure.value ?? 'The scan failed.'
  }
  else if (state === 'done' && settling.inUse()) {
    announce(finishedMessage())
  }
})

function onHung(login: string, _id: string, anonymous: boolean) {
  const text = anonymous
    ? `Your anonymous ornament for ${login} will appear on the tree within a few hours.`
    : `Your ornament for ${login} is on the tree.`
  if (steady.value) {
    announce(text)
  }
  else {
    message.value = text
  }
}

function formatTime(iso: string | null) {
  return iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null
}
</script>

<template>
  <div class="page discover">
    <div class="intro">
      <h1 class="display">
        Discover who you depend on
      </h1>
      <p>
        Scan a project's dependencies to find the people and organisations behind them, then sponsor them on GitHub or hang a thank-you ornament.
      </p>
    </div>
    <p
      role="status"
      class="status frame"
    >
      {{ message }}
    </p>

    <AccountSignIn
      v-if="!loggedIn"
      reason="Sign in to scan your dependencies. Lookups use your own GitHub account, so they count against your GitHub rate limit, not anyone else's."
      :failed="route.query.signin === 'failed'"
    />

    <template v-else>
      <section aria-labelledby="source-heading">
        <h2 id="source-heading">
          Choose what to scan
        </h2>
        <p class="status frame noscript-note">
          Reading a lockfile and scanning happen in your browser, so this page needs JavaScript.
        </p>
        <p
          v-if="sourceError"
          id="source-error"
          class="error"
          role="alert"
        >
          {{ sourceError }}
        </p>

        <div class="sources">
          <form
            class="source frame"
            aria-labelledby="repo-heading"
            @submit.prevent="readRepo"
          >
            <h3 id="repo-heading">
              One of your public repositories
            </h3>
            <p v-if="reposError">
              {{ useAccountErrorMessage(reposError, 'Your repositories could not be listed.') }}
            </p>
            <p class="field">
              <label for="repo-search">Search your repositories</label>
              <input
                id="repo-search"
                v-model="repoQuery"
                type="search"
                name="repo-search"
                aria-describedby="repo-search-count"
                aria-controls="repo"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
                @keydown.enter.prevent="readRepo"
              >
              <span
                id="repo-search-count"
                class="hint"
                aria-live="polite"
              >
                <template v-if="repoQuery.trim()">{{ matchingRepos.length }} of {{ repoNames.length }} repositories match.</template>
              </span>
            </p>
            <p class="field">
              <label for="repo">Repository</label>
              <select
                id="repo"
                v-model="selectedRepo"
                name="repo"
              >
                <option value="">
                  {{ repoQuery.trim() && matchingRepos.length === 0 ? 'No repositories match' : 'Choose a repository' }}
                </option>
                <option
                  v-for="name in matchingRepos"
                  :key="name"
                  :value="name"
                >
                  {{ name }}
                </option>
              </select>
            </p>
            <p>
              <button
                type="submit"
                class="button button--primary"
                :disabled="reading"
              >
                Read its lockfile
              </button>
            </p>
          </form>

          <form
            class="source frame"
            aria-labelledby="paste-heading"
            @submit.prevent="readPasted"
          >
            <h3 id="paste-heading">
              A lockfile or package.json
            </h3>
            <p
              id="paste-hint"
              class="hint"
            >
              Use this for private repositories. pnpm-lock.yaml, package-lock.json, yarn.lock, bun.lock and package.json all work.
              The file stays in your browser. Only package names are sent.
            </p>
            <p class="field">
              <label for="manifest">Paste the file</label>
              <textarea
                id="manifest"
                v-model="pasted"
                name="manifest"
                rows="8"
                aria-describedby="paste-hint"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="none"
                spellcheck="false"
              />
            </p>
            <p class="field">
              <label for="files">Or choose files</label>
              <input
                id="files"
                ref="files"
                type="file"
                name="files"
                multiple
                accept=".yaml,.yml,.json,.lock,application/json,text/yaml,text/plain"
              >
            </p>
            <p>
              <button
                type="submit"
                class="button button--primary"
                :disabled="reading"
              >
                Read the packages
              </button>
            </p>
          </form>
        </div>
      </section>

      <section
        v-if="packages.length > 0"
        aria-labelledby="packages-heading"
      >
        <h2
          id="packages-heading"
          ref="packagesHeading"
          tabindex="-1"
        >
          Packages to scan
        </h2>
        <p>
          {{ packages.length }} packages, {{ directCount }} of them direct dependencies.
        </p>
        <p v-if="onlyPackageJson">
          A package.json only lists direct dependencies. Add the lockfile to scan the whole tree.
        </p>
        <p v-else-if="missingDirect">
          This lockfile does not say which packages are direct dependencies. Add the package.json to rank them first.
        </p>
        <p v-if="packages.length > MAX_SCAN_PACKAGES">
          A scan covers up to {{ MAX_SCAN_PACKAGES }} packages, so only the first {{ MAX_SCAN_PACKAGES }} are scanned, direct dependencies first.
        </p>
        <p>
          <button
            type="button"
            class="button button--primary"
            :disabled="scan.state.value === 'scanning'"
            @click="startScan"
          >
            Scan {{ selected.length }} packages
          </button>
        </p>
      </section>

      <section
        v-if="scan.state.value !== 'idle'"
        ref="results"
        class="results"
        aria-labelledby="results-heading"
      >
        <h2 id="results-heading">
          Results
        </h2>
        <div class="progress">
          <template v-if="scan.state.value === 'scanning' || scan.repoTotal.value > 0">
            <label for="scan-progress">
              <template v-if="scan.repoTotal.value > 0">Scanned {{ scannedCount }} of {{ scan.repoTotal.value }} repositories</template>
              <template v-else>Finding the repositories</template>
            </label>
            <progress
              id="scan-progress"
              :max="scan.repoTotal.value || undefined"
              :value="scan.repoTotal.value ? scannedCount : undefined"
            />
          </template>
          <div class="progress__notes">
            <p
              v-if="!list.settled.value && !stopMessage"
              class="progress__note"
            >
              {{ PROGRESS_NOTES[0] }}
            </p>
            <p
              class="progress__note"
              role="alert"
            >
              {{ stopMessage }}
            </p>
            <template v-if="!list.settled.value">
              <p
                v-for="note in PROGRESS_NOTES"
                :key="note"
                class="progress__note progress__sizer"
                aria-hidden="true"
              >
                {{ note }}
              </p>
            </template>
          </div>
        </div>
        <p
          class="visually-hidden"
          aria-live="polite"
        >
          {{ announcement }}
        </p>
        <p v-if="scan.unresolved.value.length > 0">
          {{ scan.unresolved.value.length }} packages have no GitHub repository, so they are not included.
        </p>

        <h3 id="people-heading">
          People and organisations
        </h3>
        <p v-if="listedPeople.length === 0 && list.settled.value">
          No active contributors were found.
        </p>
        <TransitionGroup
          v-else
          ref="peopleList"
          tag="ol"
          :name="list.settled.value ? 'settle' : 'stream'"
          :move-class="animatedSettle ? undefined : 'settle-at-once'"
          class="items"
          aria-labelledby="people-heading"
        >
          <AccountPersonItem
            v-for="{ person, listingPending } in listedPeople.slice(0, shownPeople)"
            :key="person.login"
            :person="person"
            :listing-pending="listingPending"
            :steady="steady"
            :signed-in="loggedIn"
            @hung="onHung"
          />
        </TransitionGroup>
        <p v-if="listedPeople.length > shownPeople">
          <button
            type="button"
            class="button"
            @click="shownPeople += PAGE_SIZE"
          >
            Show {{ Math.min(PAGE_SIZE, listedPeople.length - shownPeople) }} more people
          </button>
        </p>

        <template v-if="list.settled.value">
          <h3 id="projects-heading">
            Projects
          </h3>
          <ul
            class="items"
            aria-labelledby="projects-heading"
          >
            <AccountProjectItem
              v-for="project in list.projects.value"
              :key="project.repo"
              :project="project"
              :people="scan.ranking.value.people"
              :signed-in="loggedIn"
              @hung="onHung"
            />
          </ul>
        </template>
      </section>
    </template>
  </div>
</template>

<style scoped>
.discover {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2.5rem;
  max-width: 60rem;
}

section > * {
  min-width: 0;
}

.intro {
  display: grid;
  gap: 0.75rem;
  padding-top: 1rem;
}

.intro p {
  color: var(--color-text-soft);
}

.status {
  justify-self: start;
  padding: 0.5rem 1rem;
  font-weight: 700;
}

.status:empty,
.noscript-note {
  display: none;
}

section {
  display: grid;
  gap: 1rem;
}

h2 {
  font-family: var(--font-display);
  font-size: 2.25rem;
}

h2:focus-visible {
  outline-offset: 0.25rem;
}

h3 {
  font-family: var(--font-label);
  font-size: 1.5rem;
}

.error {
  font-weight: 700;
}

.sources {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
  gap: 1rem;
  align-items: start;
}

.source {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  min-width: 0;
  padding: 1rem 1.25rem 1.25rem;
}

.hint {
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

.field {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.375rem;
}

.field label {
  font-weight: 700;
}

textarea,
select,
input[type='search'] {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.375rem 0.75rem;
  border: 2px solid var(--color-text-muted);
  border-radius: 0;
  background: var(--color-page);
  color: var(--color-text);
  font-size: max(1rem, 1em);
}

textarea {
  font-family: ui-monospace, monospace;
  font-size: 0.875rem;
  resize: vertical;
}

textarea:focus-visible,
select:focus-visible,
input[type='search']:focus-visible {
  outline-offset: 0;
  border-color: var(--color-accent-strong);
}

input[type='file'] {
  width: 100%;
  color: var(--color-text-soft);
}

input[type='file']::file-selector-button {
  min-height: 2.75rem;
  margin-inline-end: 0.75rem;
  padding: 0.25rem 1rem;
  border: 2px solid var(--color-text-muted);
  border-radius: 0;
  background: var(--color-panel-raised);
  color: var(--color-text);
  font: 700 1rem/1.2 var(--font-body);
  cursor: pointer;
}

.results {
  overflow-anchor: none;
}

.progress {
  display: grid;
  gap: 0.5rem;
}

.progress label {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.progress progress {
  width: 100%;
}

.progress__notes {
  display: grid;
}

.progress__note {
  grid-area: 1 / 1;
  max-width: 80ch;
  color: var(--color-text-soft);
}

.progress__note[role='alert'] {
  color: var(--color-text);
  font-weight: 700;
}

.progress__sizer {
  visibility: hidden;
}

@media (prefers-reduced-motion: no-preference) {
  .settle-move {
    transition: transform 250ms cubic-bezier(0.2, 0, 0, 1);
  }

  .settle-enter-active,
  .settle-leave-active {
    transition: opacity 250ms ease;
  }

  .settle-enter-from,
  .settle-leave-to {
    opacity: 0;
  }

  .settle-leave-active {
    position: absolute;
    inset-inline: 0;
  }
}

.items {
  position: relative;
  display: grid;
  gap: 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
