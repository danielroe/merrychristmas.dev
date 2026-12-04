<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import type { LocationQuery } from 'vue-router'
import type { RepoManifest } from '#shared/utils/account/types'
import { selectPackages } from '#shared/utils/discovery/lockfile/select'
import type { ManifestFormat, ParsedPackage } from '#shared/utils/discovery/lockfile/types'
import { MAX_SCAN_PACKAGES } from '#shared/utils/discovery/types'
import type { DiscoverParseRequest, ManifestSummary } from '~/composables/useDiscoverParser'
import type { DiscoverExample } from '#shared/utils/discovery/examples'
import { DISCOVER_GIVE } from '~/composables/useDiscoverGive'
import type { GiveRecipient } from '~/composables/useDiscoverGive'

definePageMeta({ keepalive: true })
const description = 'Find the people behind your dependencies, and thank them with a present under the tree or a free ornament.'
useSeoMeta({
  title: 'Discover who you depend on',
  description,
  ogTitle: 'Who do you depend on?',
  ogDescription: description,
})
defineOgImage('Home', { title: 'Who do you depend on?', description: 'Find the people behind your dependencies' }, { alt: 'Who do you depend on? A pixel-art Christmas tree on a snowy night, with presents under it.' })
useHead({ noscript: [{ innerHTML: '<style>.noscript-note{display:block!important}</style>' }] })

const PAGE_SIZE = 50
/** The manifests that list direct dependencies only, by format. */
const MANIFEST_NAMES: Partial<Record<ManifestFormat, string>> = {
  'package-json': 'package.json',
  'pyproject': 'pyproject.toml',
  'composer-json': 'composer.json',
}
/** The manifest that marks which packages are direct, for each lockfile that does not. */
const COMPANION_MANIFESTS: Partial<Record<ManifestFormat, string>> = {
  'npm': 'package.json',
  'yarn-classic': 'package.json',
  'poetry': 'pyproject.toml',
  'composer': 'composer.json',
}
/** Bulbs on the string of lights that shows how far a scan has got. */
const BULBS = 24

const route = useRoute()
const router = useRouter()
const { loggedIn } = useUserSession()
const $accountFetch = useAccountFetch()
const { repos, error: reposError, loading: repoListLoading, loadingMore: repoPageLoading } = useAccountRepos()

const message = ref('')
const repoQuery = ref(typeof route.query.repo === 'string' ? route.query.repo : '')
const repoListError = computed(() => reposError.value ? useAccountErrorMessage(reposError.value, 'Your repositories could not be listed.') : '')
const pasted = ref('')
const files = useTemplateRef('files')
const sourceError = ref('')
const reading = ref(false)
const manifests = shallowRef<ManifestSummary[]>([])
const packages = shallowRef<ParsedPackage[]>([])
const shownPeople = ref(PAGE_SIZE)
/** What the packages being scanned were read from: a repository, a file, or the pasted text. */
const scanSource = ref('')
/** The public repository the scan read through GitHub, when it read one rather than a file. */
const scannedRepo = computed(() => /^[\w.-]+\/[\w.-]+$/.test(scanSource.value) ? scanSource.value : '')

const scan = useDiscoverScan()
const exampleSlug = computed(() => typeof route.query.example === 'string' ? route.query.example : '')
const examples = useDiscoverExamples({ slug: exampleSlug, signedOut: () => !loggedIn.value, firstPage: PAGE_SIZE })
/** An example scan stands in for the people step, so a sign-in returns the visitor to it. */
const step = computed<'choose' | 'people'>(() => route.query.step === 'people' || (loggedIn.value && !!exampleSlug.value) ? 'people' : 'choose')
const hasScan = computed(() => scan.state.value !== 'idle')
const showResults = computed(() => loggedIn.value ? step.value === 'people' : !!exampleSlug.value)
const examplePackages = computed(() => examples.example.value?.packages ?? null)
/** The counts of the whole sample, when the ranking in hand is only its first page. */
const exampleTotals = computed(() => examples.example.value?.totals ?? null)
const packageCount = computed(() => examplePackages.value?.total ?? packages.value.length)
const packageDirect = computed(() => examplePackages.value?.direct ?? directCount.value)
const exampleNote = computed(() => {
  const example = examples.example.value
  if (!example) return ''
  const note = `A sample scan of ${example.source}, run on ${formatDate(example.scannedAt)}, covering ${example.packages.total} of its packages.`
  return loggedIn.value ? note : `${note} Sign in to scan your own dependencies.`
})
const resumeRepo = computed(() => typeof route.query.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(route.query.repo) ? route.query.repo : '')
const peopleStepNote = computed(() => scan.state.value === 'scanning'
  ? 'Scanning…'
  : scan.state.value === 'done' ? 'Results ready' : scan.state.value === 'failed' ? 'Stopped' : '')
const chooseHeading = useTemplateRef<HTMLElement>('chooseHeading')
const peopleHeading = useTemplateRef<HTMLElement>('peopleHeading')
const samplesHeading = useTemplateRef<HTMLElement>('samplesHeading')
const heroSamplesLink = useTemplateRef<ComponentPublicInstance>('heroSamplesLink')
const samplesButton = useTemplateRef<HTMLButtonElement>('samplesButton')
let samplesOrigin: 'hero' | 'card' = 'hero'
/** The sample scans are open, which the address asks for with `?samples` or with an example. */
const samplesOpen = computed(() => route.query.samples !== undefined || !!exampleSlug.value)
const sampleStep = computed<'choose' | 'people'>(() => exampleSlug.value ? 'people' : 'choose')

watch([samplesOpen, sampleStep], async ([open, sample]) => {
  if (route.name !== 'discover') {
    return
  }
  await nextTick()
  if (!open) {
    const target = samplesOrigin === 'hero'
      ? (heroSamplesLink.value?.$el as HTMLElement | undefined) ?? samplesButton.value
      : samplesButton.value
    target?.focus()
  }
  else {
    const heading = sample === 'people' ? peopleHeading.value : samplesHeading.value
    heading?.focus()
  }
})

watch(step, async (next) => {
  if (route.name !== 'discover') {
    return
  }
  await nextTick()
  const heading = next === 'people' ? peopleHeading.value : chooseHeading.value
  heading?.focus()
})

watch(() => route.query.repo, (repo) => {
  if (typeof repo === 'string') {
    repoQuery.value = repo
  }
})

watch(repoQuery, () => {
  sourceError.value = ''
})
const ended = computed(() => scan.state.value === 'done' || scan.state.value === 'failed')
const announcement = ref('')
let announcedAt = 0
let announcedQuarter = 0

const give = useDiscoverGive()
const giveDialog = useTemplateRef('giveDialog')
/** Recipients whose dialog was opened, by lowercased login, so the dialog follows the history. */
const recipients = new Map<string, GiveRecipient>()
let active = true

provide(DISCOVER_GIVE, {
  phaseOf: give.phaseOf,
  presentDeclined: give.presentDeclined,
  ornamentOf: give.ornamentOf,
  hung: () => void give.refreshGifts(),
  loadSponsorships: give.loadSponsorships,
  open(recipient, invoker) {
    recipients.set(recipient.login.toLowerCase(), recipient)
    giveDialog.value?.setInvoker(invoker)
    const current = router.currentRoute.value
    void router.push({ path: current.path, query: { ...current.query, give: recipient.login }, hash: current.hash })
  },
})

/** Shows the dialog the address asks for, so the back button closes it and forward opens it again. */
function followGiveQuery() {
  const current = router.currentRoute.value
  if (!active || current.name !== route.name) return
  const login = typeof current.query.give === 'string' ? current.query.give : ''
  const recipient = login ? recipients.get(login.toLowerCase()) : undefined
  if (recipient) {
    give.show(recipient)
    return
  }
  give.hide()
  if (login) {
    const { give: _, ...query } = current.query
    void router.replace({ path: current.path, query, hash: current.hash })
  }
}

watch(() => router.currentRoute.value.query.give, followGiveQuery, { immediate: true })
onActivated(() => {
  active = true
  followGiveQuery()
})
onDeactivated(() => {
  active = false
})

function closeGive() {
  give.hide()
  const current = router.currentRoute.value
  if (!current.query.give) return
  const { give: _, ...query } = current.query
  const without = router.resolve({ path: current.path, query, hash: current.hash }).fullPath
  if (window.history.state?.back === without) router.back()
  else void router.replace({ path: current.path, query, hash: current.hash })
}

const selected = computed(() => selectPackages(packages.value, MAX_SCAN_PACKAGES))
const directCount = computed(() => packages.value.filter(p => p.direct).length)
const onlyManifests = computed(() => manifests.value.length > 0 && manifests.value.every(m => m.format in MANIFEST_NAMES))
/** The manifests that would mark the direct dependencies of a lockfile that does not, and were not given. */
const missingManifests = computed(() => {
  const given = new Set(manifests.value.map(m => MANIFEST_NAMES[m.format]))
  const missing = manifests.value.filter(m => !m.knowsDirect).map(m => COMPANION_MANIFESTS[m.format])
  return [...new Set(missing)].filter(name => name !== undefined && !given.has(name))
})
const missingDirect = computed(() => missingManifests.value.length > 0)
const manifestNames = computed(() => [...new Set(manifests.value.map(m => MANIFEST_NAMES[m.format]).filter(Boolean))].join(' and '))
/** Everyone the scan found so far, counted while it runs and listed once, ranked, when it ends. */
const foundPeople = computed(() => scan.ranking.value.people.filter(person => person.listed))
const listedPeople = computed(() => ended.value ? foundPeople.value : [])
const listedProjects = computed(() => ended.value ? scan.ranking.value.projects : [])
/**
 * The people the scan found whom the account has thanked with a public gift, by login. The card
 * names the account beside them, so an anonymous gift, or one not public yet, is left out.
 */
const thankedPeople = computed(() => {
  const found = new Set(listedPeople.value.map(person => person.login.toLowerCase()))
  const logins = new Set<string>()
  for (const gift of give.gifts.value) {
    if (gift.anonymous || gift.pending) {
      continue
    }
    if (found.has(gift.to.login.toLowerCase())) {
      logins.add(gift.to.login)
    }
  }
  return [...logins].sort((a, b) => a.localeCompare(b))
})
const scannedCount = computed(() => scan.scanned.value)
const settledSummary = computed(() => {
  const totals = exampleTotals.value
  const people = totals?.listed ?? listedPeople.value.length
  if (people === 0) return ''
  const behind = scanSource.value.includes('/') ? scanSource.value : 'these packages'
  const who = people === 1 ? `1 person stands behind ${behind}` : `${people} people stand behind ${behind}`
  const sponsorable = totals?.sponsorable ?? listedPeople.value.filter(person => person.hasSponsorsListing).length
  if (sponsorable === 0) return `${who}. None of them can be sponsored yet, but each can have an ornament.`
  return `${who}, and ${sponsorable === people ? (people === 1 ? 'they' : 'all of them') : sponsorable} can be sponsored.`
})
/** Nothing was found before the scan failed, so there are no results to show. */
const failedEmpty = computed(() => scan.state.value === 'failed' && scannedCount.value === 0)
/** A card says what the visitor's own scan found, so a sample scan does not offer one. */
const shareable = computed(() => !scan.sample.value && ended.value && !failedEmpty.value && listedPeople.value.length > 0)
const litBulbs = computed(() => scan.state.value === 'done' ? BULBS : scan.repoTotal.value > 0 ? Math.floor((scannedCount.value / scan.repoTotal.value) * BULBS) : 0)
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
  'Everyone found appears here, ranked, once the scan finishes.',
  'Your GitHub rate limit is nearly used up, so the scan stopped. It resets at 00:00. Results found so far are below, and a later scan reuses them.',
  'The scan took too long and stopped. Scan again to continue: repositories already scanned are not looked up again.',
  'A newer scan from your account took over, so this one stopped.',
  'Something went wrong during the scan. Results found so far are below.',
]

function announce(text: string) {
  announcement.value = text
  announcedAt = performance.now()
}

function count(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`
}

function finishedMessage() {
  const people = count(exampleTotals.value?.listed ?? scan.ranking.value.people.filter(p => p.listed).length, 'person', 'people')
  const projects = count(scan.ranking.value.projects.length, 'project', 'projects')
  return scan.stopped.value || scan.state.value === 'failed'
    ? `The scan stopped early. ${people} and ${projects} found so far.`
    : `Scan finished: ${people} and ${projects}.`
}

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

async function openPeople(repo?: string | null) {
  const current = router.currentRoute.value
  const query: LocationQuery = { ...current.query, step: 'people' }
  if (repo === null) {
    delete query.repo
  }
  else if (repo) {
    query.repo = repo
  }
  delete query.give
  await router.push({ path: current.path, query, hash: current.hash })
}

async function goToChoose() {
  const current = router.currentRoute.value
  const query: LocationQuery = { ...current.query }
  delete query.step
  delete query.repo
  delete query.give
  delete query.example
  await router.push({ path: current.path, query, hash: current.hash })
}

/** Shows an example scan, as the scan that produced it left it. */
function showExample(example: DiscoverExample) {
  scan.loadExample(example)
  if (loggedIn.value) {
    give.loadSponsorships()
  }
  manifests.value = []
  packages.value = []
  scanSource.value = example.source
  shownPeople.value = PAGE_SIZE
  message.value = finishedMessage()
}

/** Shows the sample the address names, as the scan that produced it left it, or lets the last one go. */
function applyExample() {
  const example = examples.example.value
  if (example && example.slug === exampleSlug.value) {
    showExample(example)
  }
  else {
    scan.reset()
  }
}

if (import.meta.client) {
  applyExample()
}

// The server renders the sample too, so the page does not arrive short and then grow.
onServerPrefetch(async () => {
  await examples.ready.catch(() => {})
  applyExample()
})

watch([examples.example, exampleSlug], applyExample)

/**
 * Reads the rest of the sample once the page is up: the payload carries only its first page, so a
 * shared link stays small and the first paint does not wait for the whole ranking.
 */
async function fillExample() {
  if (!examples.example.value?.totals) {
    return
  }
  const whole = await examples.loadFull().catch(() => null)
  if (whole && whole.slug === exampleSlug.value) {
    showExample(whole)
  }
}

onMounted(fillExample)
watch(examples.example, fillExample)

async function chooseExample(slug: string) {
  const current = router.currentRoute.value
  if (current.query.example === slug) return
  await router.push({ path: current.path, query: { ...current.query, example: slug }, hash: current.hash })
}

async function openSamples(from: 'hero' | 'card' = 'card') {
  samplesOrigin = from
  const current = router.currentRoute.value
  await router.push({ path: current.path, query: { ...current.query, samples: '1' }, hash: current.hash })
}

async function backToSamples() {
  const current = router.currentRoute.value
  const query: LocationQuery = { ...current.query }
  delete query.example
  query.samples = '1'
  await router.push({ path: current.path, query, hash: current.hash })
}

async function closeSamples() {
  const current = router.currentRoute.value
  const query: LocationQuery = { ...current.query }
  delete query.example
  delete query.samples
  delete query.give
  await router.push({ path: current.path, query, hash: current.hash })
}

/**
 * Reads the packages from `sources` in the browser and scans them at once. A file read from a
 * repository that is not a supported format is left out, as long as another one is.
 */
async function scanParsed(sources: DiscoverParseRequest['sources'], source: string, repo: string | null = null) {
  const parsed = await parseDiscoverSources({ sources, skipUnsupported: repo !== null })
  if (parsed.packages.length === 0) {
    sourceError.value = 'No packages were found in that file.'
    return
  }
  manifests.value = parsed.manifests
  packages.value = parsed.packages
  scanSource.value = source
  const total = packages.value.length
  message.value = total > MAX_SCAN_PACKAGES
    ? `Scanning ${MAX_SCAN_PACKAGES} of the ${total} packages in ${source}, direct dependencies first. This can take a minute or two.`
    : `Scanning ${count(total, 'package', 'packages')} from ${source}. This can take a minute or two.`
  void startScan()
  await openPeople(repo)
  await nextTick()
  peopleHeading.value?.focus()
}

async function readRepo(name: string) {
  sourceError.value = ''
  repoQuery.value = name
  const [owner, repoName] = name.split('/')
  if (!owner || !repoName) {
    sourceError.value = 'Type a repository as owner/name.'
    return
  }
  if (reading.value) return
  reading.value = true
  try {
    const found = await $accountFetch<RepoManifest[]>(`/api/account/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repoName)}/manifests`)
    await scanParsed(found, `${owner}/${repoName}`, `${owner}/${repoName}`)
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
    sourceError.value = 'Paste a lockfile or manifest, or choose a file.'
    return
  }
  if (reading.value) return
  reading.value = true
  try {
    await scanParsed(texts, texts.length > 1 ? `${texts.length} files` : files.value?.files?.length ? texts[0]!.name : 'the pasted text')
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
  await scan.start(selected.value)
}

watch(() => scan.state.value, (state) => {
  if (state === 'failed' && scan.scanned.value === 0) {
    message.value = scan.failure.value ?? 'The scan failed.'
    if (step.value === 'choose') announce(message.value)
    return
  }
  if (state === 'done' || state === 'failed') {
    message.value = finishedMessage()
    if (step.value === 'choose') announce(message.value)
  }
})

function hungMessage(login: string, anonymous: boolean) {
  return anonymous
    ? `Your anonymous ornament for ${login} will appear on the tree within a few hours.`
    : `Your ornament for ${login} is on the tree.`
}

function onHung(login: string, _id: string, anonymous: boolean) {
  message.value = hungMessage(login, anonymous)
}

/** An ornament hung from the username search, which sits outside the scan's status message. */
function announceHung(login: string, _id: string, anonymous: boolean) {
  announce(hungMessage(login, anonymous))
}

function formatTime(iso: string | null) {
  return iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : null
}

function formatDate(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
}
</script>

<template>
  <div
    class="page discover"
    :class="{ 'discover--results': showResults }"
  >
    <header class="hero">
      <DiscoverLights
        class="hero__lights"
        :bulbs="BULBS"
        :lit="BULBS"
        stagger
      />
      <h1 class="display">
        Discover who you depend on
      </h1>
      <p class="hero__lead">
        Find who looked after your dependencies this year, and thank them with a present or an ornament.
      </p>
      <p
        v-if="!loggedIn && !samplesOpen"
        class="hero__actions"
      >
        <NuxtLink
          ref="heroSamplesLink"
          class="button"
          :to="{ path: '/discover', query: { ...route.query, samples: '1' } }"
          @click="samplesOrigin = 'hero'"
        >
          See a sample scan
        </NuxtLink>
      </p>
    </header>

    <template v-if="!loggedIn && !samplesOpen">
      <ol
        class="how frame"
        aria-label="How it works"
      >
        <li>
          <TreeStatIcon
            icon="tree"
            :scale="3"
          />
          <span>Pick one of your repositories, paste a lockfile, or look someone up by username.</span>
        </li>
        <li>
          <TreeStatIcon
            icon="light"
            :scale="3"
          />
          <span>Meet the people behind its dependencies, with what each of them worked on this year.</span>
        </li>
        <li>
          <TreeStatIcon
            icon="present"
            :scale="3"
          />
          <span>Sponsor one on GitHub for a present under the tree, or hang a free thank-you ornament.</span>
        </li>
      </ol>

      <div class="start">
        <AccountSignIn
          reason="Sign in to scan your dependencies. Lookups use your own GitHub account, so they count against your GitHub rate limit, not anyone else's."
          :failed="route.query.signin === 'failed'"
        />
        <section
          class="start__samples frame"
          aria-labelledby="samples-intro-heading"
        >
          <h2 id="samples-intro-heading">
            See what a scan looks like
          </h2>
          <p>Pick a project to see the people behind its dependencies.</p>
          <p>
            <button
              ref="samplesButton"
              type="button"
              class="button button--primary"
              @click="openSamples('card')"
            >
              See sample scans
            </button>
          </p>
          <p class="hint noscript-note">
            The sample scans open in your browser, so this button needs JavaScript.
          </p>
        </section>
      </div>
    </template>

    <template v-if="!loggedIn && samplesOpen">
      <nav
        class="steps steps--samples"
        aria-label="Progress"
      >
        <ol>
          <li :aria-current="sampleStep === 'choose' ? 'step' : undefined">
            <button
              v-if="sampleStep === 'people'"
              type="button"
              class="step"
              @click="backToSamples"
            >
              <span
                class="step__number"
                aria-hidden="true"
              />
              <span class="step__label">Choose a sample scan</span>
            </button>
            <span
              v-else
              class="step"
            >
              <span
                class="step__number"
                aria-hidden="true"
              />
              <span class="step__label">Choose a sample scan</span>
            </span>
          </li>
          <li :aria-current="sampleStep === 'people' ? 'step' : undefined">
            <span
              class="step"
              :class="{ 'step--todo': sampleStep === 'choose' }"
            >
              <span
                class="step__number"
                aria-hidden="true"
              />
              <span class="step__label">The people behind it</span>
            </span>
          </li>
        </ol>
        <button
          type="button"
          class="button"
          @click="closeSamples"
        >
          Back to sign in
        </button>
      </nav>

      <section
        v-if="sampleStep === 'choose'"
        class="step-panel samples"
        aria-labelledby="samples-heading"
      >
        <h2
          id="samples-heading"
          ref="samplesHeading"
          tabindex="-1"
        >
          Choose a sample scan
        </h2>
        <p class="hint">
          Each is a real scan, run once, so you can look around before you sign in.
        </p>
        <DiscoverExamples
          :examples="examples.list.value"
          :pending="examples.listPending.value"
          :error="examples.listError.value"
          @choose="chooseExample"
        />
      </section>
    </template>

    <template v-if="loggedIn">
      <nav
        class="steps"
        aria-label="Progress"
      >
        <ol>
          <li :aria-current="step === 'choose' ? 'step' : undefined">
            <button
              v-if="step === 'people'"
              type="button"
              class="step"
              @click="goToChoose"
            >
              <span
                class="step__number"
                aria-hidden="true"
              />
              <span class="step__label">Choose what to scan</span>
            </button>
            <span
              v-else
              class="step"
            >
              <span
                class="step__number"
                aria-hidden="true"
              />
              <span class="step__label">Choose what to scan</span>
            </span>
          </li>
          <li :aria-current="step === 'people' ? 'step' : undefined">
            <button
              v-if="step === 'choose' && hasScan"
              type="button"
              class="step"
              @click="openPeople()"
            >
              <span
                class="step__number"
                aria-hidden="true"
              />
              <span class="step__label">The people behind it</span>
              <span
                v-if="peopleStepNote"
                class="step__note"
              >{{ peopleStepNote }}</span>
            </button>
            <span
              v-else
              class="step"
              :class="{ 'step--todo': !hasScan }"
            >
              <span
                class="step__number"
                aria-hidden="true"
              />
              <span class="step__label">The people behind it</span>
              <span
                v-if="!hasScan"
                class="step__note"
              >Not started</span>
              <span
                v-else-if="peopleStepNote"
                class="step__note"
              >{{ peopleStepNote }}</span>
            </span>
          </li>
        </ol>
      </nav>

      <section
        v-if="step === 'choose'"
        class="choose step-panel"
        aria-labelledby="source-heading"
      >
        <h2
          id="source-heading"
          ref="chooseHeading"
          tabindex="-1"
        >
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
          <section
            class="source frame"
            aria-labelledby="repo-heading"
          >
            <h3 id="repo-heading">
              A repository
            </h3>
            <p class="hint">
              Read through GitHub, public repositories only.
            </p>
            <DiscoverRepoPicker
              v-model="repoQuery"
              :repos="repos"
              :loading="repoListLoading"
              :loading-more="repoPageLoading"
              :repos-error="repoListError"
              :busy="reading"
              @scan="readRepo"
            />
          </section>

          <form
            class="source frame"
            aria-labelledby="paste-heading"
            @submit.prevent="readPasted"
          >
            <h3 id="paste-heading">
              A lockfile or manifest
            </h3>
            <p
              id="paste-hint"
              class="hint"
            >
              For private repositories. Lockfiles and manifests from npm, Python, Rust, Ruby, Go and PHP all work, such as pnpm-lock.yaml, uv.lock, Cargo.lock, Gemfile.lock, go.mod or composer.lock.
              The file stays in your browser. Only package names are sent.
            </p>
            <p class="field">
              <label for="manifest">Paste the file</label>
              <textarea
                id="manifest"
                v-model="pasted"
                name="manifest"
                rows="4"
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
                accept=".yaml,.yml,.json,.lock,.toml,.txt,.mod,application/json,text/yaml,text/plain"
              >
            </p>
            <p>
              <button
                type="submit"
                class="button"
                :aria-disabled="reading ? 'true' : undefined"
              >
                Scan the file
              </button>
            </p>
          </form>

          <section
            class="source source--wide frame"
            aria-labelledby="person-heading"
          >
            <h3 id="person-heading">
              A person
            </h3>
            <p class="hint">
              Already know who you want to thank? Find them by their GitHub username.
            </p>
            <DiscoverPersonSearch @hung="announceHung" />
          </section>
        </div>
      </section>
    </template>

    <template v-if="showResults">
      <section
        class="results step-panel"
        aria-labelledby="results-heading"
      >
        <div class="results__head">
          <h2
            id="results-heading"
            ref="peopleHeading"
            tabindex="-1"
          >
            The people behind it
          </h2>
          <button
            v-if="loggedIn"
            type="button"
            class="button"
            @click="goToChoose"
          >
            Scan something else
          </button>
        </div>
        <p
          v-if="exampleNote"
          class="example-note frame"
        >
          {{ exampleNote }}
        </p>
        <p
          v-if="exampleSlug && examples.exampleError.value"
          class="status frame error"
          role="alert"
        >
          {{ examples.exampleError.value }}
        </p>
        <template v-if="!hasScan && exampleSlug">
          <p
            v-if="!examples.exampleError.value"
            class="status frame"
            role="status"
          >
            Loading the sample scan…
          </p>
        </template>
        <template v-else-if="!hasScan">
          <div class="empty frame">
            <TreeStatIcon
              icon="light"
              :scale="3"
            />
            <div class="empty__body">
              <p>Nothing is being scanned right now.</p>
              <p
                v-if="resumeRepo"
                class="empty__actions"
              >
                <button
                  type="button"
                  class="button button--primary"
                  :aria-disabled="reading ? 'true' : undefined"
                  @click="readRepo(resumeRepo)"
                >
                  {{ reading ? 'Reading the repository…' : `Scan ${resumeRepo}` }}
                </button>
                <button
                  type="button"
                  class="button"
                  @click="goToChoose"
                >
                  Choose something else
                </button>
              </p>
              <p v-else>
                <button
                  type="button"
                  class="button button--primary"
                  @click="goToChoose"
                >
                  Choose what to scan
                </button>
              </p>
              <p
                v-if="sourceError"
                class="error"
                role="alert"
              >
                {{ sourceError }}
              </p>
            </div>
          </div>
        </template>
        <template v-else>
          <p
            role="status"
            aria-label="Scan progress"
            class="status frame"
          >
            {{ message }}
          </p>
          <div
            class="progress frame"
            :class="{ 'progress--done': ended }"
          >
            <DiscoverLights
              class="progress__lights"
              :bulbs="BULBS"
              :lit="litBulbs"
            />
            <div class="progress__counts">
              <template v-if="scan.state.value === 'scanning' || scan.repoTotal.value > 0">
                <label for="scan-progress">
                  <template v-if="scan.repoTotal.value > 0">Scanned {{ scannedCount }} of {{ scan.repoTotal.value }} repositories</template>
                  <template v-else>Finding the repositories</template>
                </label>
                <progress
                  id="scan-progress"
                  class="visually-hidden"
                  :max="scan.repoTotal.value || undefined"
                  :value="scan.repoTotal.value ? scannedCount : undefined"
                />
              </template>
              <p
                v-if="!failedEmpty && !ended"
                class="progress__found"
                aria-hidden="true"
              >
                {{ count(foundPeople.length, 'person', 'people') }} so far
              </p>
            </div>
            <p
              v-if="ended && settledSummary"
              class="progress__summary"
            >
              {{ settledSummary }}
            </p>
            <div class="progress__packages">
              <p>
                {{ count(packageCount, 'package', 'packages') }}, {{ packageDirect }} of them direct {{ packageDirect === 1 ? 'dependency' : 'dependencies' }}.
                <template v-if="packages.length > MAX_SCAN_PACKAGES">
                  A scan covers up to {{ MAX_SCAN_PACKAGES }} packages, so only the first {{ MAX_SCAN_PACKAGES }} are scanned, direct dependencies first.
                </template>
              </p>
              <p v-if="onlyManifests">
                <template v-if="manifestNames.includes(' and ')">
                  {{ manifestNames }} only list direct dependencies. Add the lockfiles to scan the whole tree.
                </template>
                <template v-else>
                  A {{ manifestNames }} only lists direct dependencies. Add the lockfile to scan the whole tree.
                </template>
              </p>
              <p v-else-if="missingDirect">
                This lockfile does not say which packages are direct dependencies. Add the {{ missingManifests.join(' and ') }} to rank them first.
              </p>
            </div>
            <div class="progress__notes">
              <p
                v-if="!ended && !stopMessage"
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
              <template v-if="!ended">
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
            v-if="scan.unresolved.value.length > 0"
            class="results__aside"
          >
            {{ scan.unresolved.value.length }} packages have no GitHub repository, so they are not included.
          </p>
          <p
            v-if="scan.lookupFailed.value.length > 0"
            class="results__aside"
          >
            {{ count(scan.lookupFailed.value.length, 'package', 'packages') }} couldn't be looked up right now, so {{ scan.lookupFailed.value.length === 1 ? 'it is' : 'they are' }} not included. Try again later.
          </p>
          <DiscoverShareResult
            v-if="shareable"
            :people="listedPeople.length"
            :packages="selected.length"
            :thanked="thankedPeople"
            :repo="scannedRepo || undefined"
          />

          <h3
            v-if="!failedEmpty && ended"
            id="people-heading"
          >
            People and organisations
          </h3>
          <div
            v-if="!failedEmpty && listedPeople.length === 0 && ended"
            class="empty frame"
          >
            <TreeStatIcon
              icon="ornament"
              :scale="3"
            />
            <p>
              Nobody has committed to these repositories in the last year.
              <template v-if="onlyManifests">
                A lockfile covers every dependency, not just the direct ones, so it may find more people.
              </template>
            </p>
          </div>
          <ol
            v-else-if="!failedEmpty && ended"
            class="items"
            aria-labelledby="people-heading"
          >
            <AccountPersonItem
              v-for="person in listedPeople.slice(0, shownPeople)"
              :key="person.login"
              :person="person"
              :signed-in="loggedIn"
              @hung="onHung"
            />
          </ol>
          <p v-if="listedPeople.length > shownPeople">
            <button
              type="button"
              class="button"
              @click="shownPeople += PAGE_SIZE"
            >
              Show {{ Math.min(PAGE_SIZE, listedPeople.length - shownPeople) }} more people
            </button>
          </p>

          <template v-if="listedProjects.length > 0">
            <h3 id="projects-heading">
              Projects
            </h3>
            <ul
              class="items items--projects"
              aria-labelledby="projects-heading"
            >
              <AccountProjectItem
                v-for="project in listedProjects"
                :key="project.repo"
                :project="project"
                :people="scan.ranking.value.people"
                :signed-in="loggedIn"
                @hung="onHung"
              />
            </ul>
          </template>
        </template>
      </section>
    </template>

    <p
      class="visually-hidden"
      aria-live="polite"
    >
      {{ announcement }}
    </p>
    <GiveDialog
      v-if="loggedIn"
      ref="giveDialog"
      :flow="give.current.value"
      @close="closeGive"
      @followed="give.followed"
      @check-again="give.checkAgain"
      @place="give.place"
      @update:anonymous="give.setAnonymous"
    />
  </div>
</template>

<style scoped>
.discover {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 2.5rem;
  max-width: 64rem;
}

.discover--results {
  gap: 1.5rem;
}

.discover--results .hero__lights {
  display: none;
}

section > * {
  min-width: 0;
}

.hero {
  display: grid;
  gap: 1rem;
  padding-top: 0.5rem;
}

.hero__lights {
  margin-bottom: 0.5rem;
}

.steps ol {
  counter-reset: step;
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.steps--samples {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem 1rem;
  align-items: center;
  justify-content: space-between;
}

.steps--samples > ol {
  flex: 1 1 20rem;
}

.start {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  gap: 1rem;
}

.start__samples {
  display: grid;
  gap: 0.75rem;
  align-content: start;
  justify-items: start;
  padding: 1.25rem 1.5rem 1.5rem;
}

.start__samples h2 {
  font-size: 2rem;
}

.steps li {
  counter-increment: step;
  flex: 1 1 14rem;
  min-width: 0;
}

.step {
  display: flex;
  gap: 0.5rem;
  align-items: baseline;
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 2px solid transparent;
  background: none;
  color: var(--color-text-muted);
  font: inherit;
  text-align: start;
}

button.step {
  cursor: pointer;
}

button.step:hover {
  color: var(--color-accent-strong);
}

.step__number {
  flex: none;
  display: inline-grid;
  place-items: center;
  width: 1.75rem;
  height: 1.75rem;
  border: 2px solid currentColor;
  font-family: var(--font-label);
  line-height: 1;
}

.step__number::before {
  content: counter(step);
}

.step__label {
  font-family: var(--font-label);
  font-size: 1.125rem;
  line-height: 1.2;
}

.step__note {
  color: var(--color-accent-strong);
  font-size: 0.75rem;
}

[aria-current='step'] .step {
  color: var(--color-text);
}

[aria-current='step'] .step__number {
  border-image: var(--border-primary);
  border-image-slice: 2;
  background: var(--color-accent);
  color: var(--color-ink);
}

.step--todo .step__number {
  border-style: dashed;
}

@media (prefers-reduced-motion: no-preference) {
  .step-panel {
    animation: step-in 220ms ease-out both;
  }
}

@keyframes step-in {
  from {
    opacity: 0;
    translate: 0 0.5rem;
  }
}

.hero__lead {
  max-width: 52ch;
  color: var(--color-text-soft);
  font-size: 1.125rem;
}

.hero__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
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

.how {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
  gap: 1.25rem 2rem;
  margin: 0;
  padding: 1.25rem 1.5rem;
  list-style: none;
  counter-reset: how;
}

.how li {
  display: grid;
  grid-template-columns: 3rem minmax(0, 1fr);
  gap: 0.75rem;
  align-items: center;
}

.how li :deep(svg) {
  justify-self: center;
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
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 24rem), 1fr));
  gap: 1rem;
  align-items: start;
}

.source {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 0.875rem;
  min-width: 0;
  padding: 1rem 1.25rem 1.25rem;
}

.source--wide {
  grid-column: 1 / -1;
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

textarea {
  width: 100%;
  min-height: 2.75rem;
  padding: 0.375rem 0.75rem;
  border: 2px solid var(--color-text-muted);
  border-radius: 0;
  background: var(--color-page);
  color: var(--color-text);
  font-family: ui-monospace, monospace;
  font-size: 0.875rem;
  resize: vertical;
}

textarea:focus-visible {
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

.results__head {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
  justify-content: space-between;
}

.example-note {
  max-width: 80ch;
  padding: 0.5rem 1rem;
  color: var(--color-text-soft);
}

.empty__body {
  display: grid;
  gap: 0.75rem;
}

.empty__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.progress {
  display: grid;
  gap: 0.875rem;
  padding: 1rem 1.25rem 1.125rem;
}

.progress__counts {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1.5rem;
  align-items: baseline;
  justify-content: space-between;
}

.progress label,
.progress__found {
  font-family: var(--font-label);
  font-size: 1.5rem;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.progress__found {
  color: var(--color-accent-strong);
}

.progress__summary {
  font-family: var(--font-label);
  font-size: 1.75rem;
  line-height: 1.15;
  color: var(--color-accent-strong);
  text-wrap: balance;
}

.progress__packages {
  display: grid;
  gap: 0.25rem;
  color: var(--color-text-soft);
}

.progress__notes {
  display: grid;
}

.progress__note {
  grid-area: 1 / 1;
  max-width: 80ch;
  color: var(--color-text-soft);
}

.progress__note:empty {
  display: none;
}

.progress__note[role='alert'] {
  color: var(--color-text);
  font-weight: 700;
}

.progress__sizer {
  visibility: hidden;
}

.results__aside {
  color: var(--color-text-soft);
}

.empty {
  display: flex;
  gap: 1rem;
  align-items: center;
  padding: 1rem 1.25rem;
}

.items {
  position: relative;
  display: grid;
  gap: 0.5rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.items--projects {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 28rem), 1fr));
  align-items: start;
}

@media (width < 48rem) {
  .discover--results {
    gap: 0.75rem;
    padding-block-start: 1rem;
  }

  .discover--results .hero {
    gap: 0.25rem;
    padding-top: 0;
  }

  .discover--results .hero__lead {
    display: none;
  }

  .discover--results .hero .display {
    font-size: 1.875rem;
  }

  .steps ol {
    gap: 0.25rem 0.5rem;
  }

  .steps li {
    flex: 1 1 8rem;
  }

  .steps--samples {
    gap: 0.5rem;
  }

  .steps--samples > ol {
    flex: 1 1 100%;
  }

  .step {
    gap: 0.375rem;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.25rem 0.375rem;
  }

  .step__number {
    width: 1.5rem;
    height: 1.5rem;
    font-size: 0.875rem;
  }

  .step__label {
    font-size: 0.9375rem;
    line-height: 1.15;
  }

  .results {
    gap: 0.625rem;
  }

  .results__head h2 {
    font-size: 1.625rem;
  }

  .example-note,
  .results .status {
    padding: 0.375rem 0.75rem;
    font-size: 0.875rem;
    line-height: 1.4;
  }

  .results .progress {
    gap: 0.5rem;
    padding: 0.75rem 1rem;
  }

  .results .progress label,
  .results .progress__found {
    font-size: 1.125rem;
  }

  .results .progress__summary {
    font-size: 1.375rem;
  }

  .results .progress__packages {
    font-size: 0.875rem;
    line-height: 1.4;
  }

  .results h3 {
    font-size: 1.25rem;
  }
}
</style>
