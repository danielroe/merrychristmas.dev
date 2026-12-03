<script setup lang="ts">
import type { ResultCard, ResultCardRequest } from '#shared/utils/result-card'
import { MAX_CARD_CANDIDATES } from '#shared/utils/result-card'
import { resultShareLink } from '#shared/utils/share'

const props = defineProps<{
  /** How many people the scan found behind the dependencies. */
  people: number
  /** How many packages the scan read. */
  packages: number
  /** The people the scan found whom the account has thanked with a public gift, by login. */
  thanked: string[]
  /** The public repository the scan read through GitHub, if it read one. */
  repo?: string
}>()

const SHARE_TITLE = 'The people behind my dependencies'

const id = useId()
const origin = useRequestURL().origin
const showName = ref(true)
const showThanks = ref(true)
const showRepo = ref(true)
const candidates = computed(() => props.thanked.slice(0, MAX_CARD_CANDIDATES))
/** Whether the card may name the people it thanked, which it can only do beside the account's name. */
const listThanks = computed(() => showName.value && showThanks.value)
/** The card the server signed, which says how many people it really found to have been thanked. */
const card = shallowRef<ResultCard | null>(null)
const path = ref('')
const creating = ref(false)
const failure = ref('')

const pageUrl = computed(() => path.value ? new URL(path.value, origin).href : '')
const links = computed(() => card.value
  ? [
      { name: 'Bluesky', href: resultShareLink(card.value, 'bluesky', pageUrl.value) },
      { name: 'X', href: resultShareLink(card.value, 'x', pageUrl.value) },
    ]
  : [])

let latest = 0

/** Signs a card for the options as they are, so no link holds an option the account has turned off. */
async function refreshLink() {
  if (props.people < 1) {
    return
  }
  const run = ++latest
  path.value = ''
  card.value = null
  creating.value = true
  failure.value = ''
  const body: ResultCardRequest = {
    people: props.people,
    packages: props.packages,
    name: showName.value,
    ...(candidates.value.length > 0 ? { logins: candidates.value } : {}),
    listThanks: listThanks.value,
    ...(showRepo.value && props.repo ? { repo: props.repo } : {}),
  }
  try {
    const signed = await $fetch<{ path: string, card: ResultCard }>('/api/cards', { method: 'POST', body })
    if (run === latest) {
      path.value = signed.path
      card.value = signed.card
    }
  }
  catch (error) {
    if (run === latest) {
      failure.value = useAccountErrorMessage(error, 'A link to share could not be made. Try again.')
    }
  }
  finally {
    if (run === latest) {
      creating.value = false
    }
  }
}

watch([showName, listThanks, showRepo, () => props.people, () => props.packages, () => props.repo, () => props.thanked.join(',')], () => void refreshLink(), { immediate: true })

/** A card that names nobody cannot list the people it thanked, so its people go with its name. */
watch(showName, (shown) => {
  if (!shown) {
    showThanks.value = false
  }
})
</script>

<template>
  <section
    class="share frame"
    :aria-labelledby="`${id}-title`"
  >
    <h3 :id="`${id}-title`">
      Share your result
    </h3>
    <p class="share__lead">
      A card with the numbers, and a link that invites people to scan their own dependencies.
    </p>
    <fieldset class="share__options">
      <legend>On the card</legend>
      <p class="share__option">
        <input
          :id="`${id}-name`"
          v-model="showName"
          type="checkbox"
        >
        <label :for="`${id}-name`">My name and picture</label>
      </p>
      <p
        v-if="candidates.length > 0"
        class="share__option"
      >
        <input
          :id="`${id}-thanks`"
          v-model="showThanks"
          type="checkbox"
          :disabled="!showName"
          :aria-describedby="showName ? undefined : `${id}-thanks-hint`"
        >
        <label :for="`${id}-thanks`">The people I thanked</label>
        <span
          v-if="!showName"
          :id="`${id}-thanks-hint`"
          class="share__hint"
        >Only with your name.</span>
      </p>
      <p
        v-if="repo"
        class="share__option"
      >
        <input
          :id="`${id}-repo`"
          v-model="showRepo"
          type="checkbox"
        >
        <label :for="`${id}-repo`">The repository, {{ repo }}</label>
      </p>
    </fieldset>
    <p
      v-if="failure"
      class="share__error"
      role="alert"
    >
      {{ failure }}
    </p>
    <p
      v-if="creating"
      class="share__status"
      aria-live="polite"
    >
      Preparing your link…
    </p>
    <ShareLinks
      v-if="pageUrl"
      heading="Share the card"
      :share-title="SHARE_TITLE"
      :url="pageUrl"
      :links="links"
      :heading-level="3"
    />
  </section>
</template>

<style scoped>
.share {
  display: grid;
  gap: 0.75rem;
  padding: 1rem 1.25rem 1.25rem;
}

.share h3 {
  font-family: var(--font-label);
  font-size: 1.5rem;
}

.share__lead {
  color: var(--color-text-soft);
}

.share__options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1.5rem;
  margin: 0;
  padding: 0;
  border: 0;
}

.share__options legend {
  padding: 0;
  color: var(--color-text-soft);
  font-size: 0.875rem;
}

.share__option {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  max-width: none;
}

.share__option input {
  flex: none;
  width: 1.25rem;
  height: 1.25rem;
  margin: 0;
  accent-color: var(--color-accent-strong);
}

.share__option input[disabled] {
  cursor: not-allowed;
}

.share__hint {
  color: var(--color-text-muted);
  font-size: 0.875rem;
}

.share__status {
  min-height: 1.5em;
  color: var(--color-text-soft);
  font-size: 0.875rem;
}

.share__error {
  font-weight: 700;
}
</style>
