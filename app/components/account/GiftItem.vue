<script setup lang="ts">
import type { AccountGift, AccountSponsorship } from '#shared/utils/account/types'
import { parcelImage } from '#shared/utils/art/parcel'
import { CUSTOM_MESSAGE_FALLBACK, ORNAMENT_MESSAGES } from '#shared/utils/ornament-messages'

const PARCEL = parcelImage({ width: 16, height: 16 })
const SCALE = 3

const props = defineProps<{
  gift: AccountGift
  /** The active sponsorship behind a present, once it has loaded. */
  sponsorship?: AccountSponsorship
  busy: boolean
  /** Set while the present is still being placed, before it has a page or a place on the tree. */
  placing?: boolean
}>()

const emit = defineEmits<{
  setAnonymous: [anonymous: boolean]
  remove: []
}>()

const id = useId()
const { focusGift } = useTreeFocus()
const step = ref<'switch' | 'remove' | null>(null)
const more = ref(false)
const switchButton = useTemplateRef('switchButton')
const removeButton = useTemplateRef('removeButton')
const confirmButton = useTemplateRef('confirmButton')
const moreButton = useTemplateRef('moreButton')

const kindName = computed(() => props.gift.kind === 'present' ? 'present' : 'ornament')
const label = computed(() => `${props.gift.kind === 'present' ? 'Present' : 'Ornament'} for ${props.gift.to.login}`)

async function ask(next: 'switch' | 'remove') {
  step.value = next
  await nextTick()
  confirmButton.value?.focus()
}

async function cancel() {
  const from = step.value
  step.value = null
  await nextTick()
  ;(from === 'switch' ? switchButton : removeButton).value?.focus()
}

async function closeMore() {
  if (!more.value) return
  more.value = false
  await nextTick()
  moreButton.value?.focus()
}

let refocusSwitch = false

function confirm() {
  refocusSwitch = step.value === 'switch'
  if (refocusSwitch) emit('setAnonymous', !props.gift.anonymous)
  else emit('remove')
  step.value = null
}

watch(() => props.busy, async (busy) => {
  if (busy || !refocusSwitch) return
  refocusSwitch = false
  await nextTick()
  switchButton.value?.focus()
})
</script>

<template>
  <AccountRow
    :title-id="`${id}-name`"
    :placed-at="gift.placedAt"
  >
    <template #art>
      <svg
        v-if="gift.pending"
        class="parcel"
        :width="PARCEL.width * SCALE"
        :height="PARCEL.height * SCALE"
        :viewBox="`0 0 ${PARCEL.width} ${PARCEL.height}`"
        shape-rendering="crispEdges"
        aria-hidden="true"
        focusable="false"
      >
        <path
          v-for="path in PARCEL.paths"
          :key="path.color"
          :fill="path.color"
          :d="path.d"
        />
      </svg>
      <TreeSprite
        v-else
        :id="gift.id"
        :kind="gift.kind"
        :scale="SCALE"
      />
    </template>
    <template #title>
      {{ label }}
    </template>
    <template #meta>
      <template v-if="gift.message">
        “{{ gift.customMessage || ORNAMENT_MESSAGES[gift.message] }}”
      </template>
      <template v-else-if="gift.since">
        Sponsoring since {{ gift.since }}
      </template>
    </template>
    <template #tags>
      <AccountTag v-if="gift.anonymous">
        Anonymous
      </AccountTag>
      <AccountTag
        v-if="gift.pending"
        tone="waiting"
      >
        On the tree within a few hours
      </AccountTag>
      <AccountTag v-if="gift.lockedAnonymous">
        Private on GitHub
      </AccountTag>
      <AccountTag
        v-if="sponsorship?.isNew"
        tone="new"
      >
        New this Christmas
      </AccountTag>
      <AccountTag v-if="sponsorship?.isOneTimePayment">
        One-time
      </AccountTag>
    </template>

    <div
      v-if="step"
      class="confirm"
    >
      <p :id="`${id}-confirm-text`">
        <template v-if="step === 'remove'">
          Remove the {{ kindName }} for {{ gift.to.login }} from the tree?
        </template>
        <template v-else-if="gift.anonymous">
          It gets a new link and a new look, with your name and theirs on it.
        </template>
        <template v-else>
          It gets a new link and a new look, with their name on it and not yours. The old link stops working, and images already shared elsewhere stay as they are.
          <template v-if="gift.customMessage">
            Your own message is replaced by “{{ ORNAMENT_MESSAGES[CUSTOM_MESSAGE_FALLBACK] }}”
          </template>
        </template>
      </p>
      <p class="actions">
        <button
          ref="confirmButton"
          type="button"
          class="button"
          :class="step === 'remove' ? 'button--danger' : 'button--primary'"
          :aria-describedby="`${id}-confirm-text`"
          :disabled="busy"
          @click="confirm"
        >
          {{ step === 'remove' ? 'Yes, remove it' : gift.anonymous ? 'Make it public' : 'Make it anonymous' }}
        </button>
        <button
          type="button"
          class="button"
          @click="cancel"
        >
          {{ step === 'remove' ? 'Keep it' : gift.anonymous ? 'Keep it anonymous' : 'Keep it public' }}
        </button>
      </p>
    </div>
    <p
      v-else
      class="account-actions"
      @keydown.esc="closeMore"
    >
      <template v-if="!gift.pending">
        <button
          v-if="placing"
          :id="`${id}-view`"
          type="button"
          class="button button--primary"
          :aria-labelledby="`${id}-view ${id}-name`"
          disabled
        >
          View it
        </button>
        <NuxtLink
          v-else
          :id="`${id}-view`"
          class="button button--primary"
          :to="`/gift/${gift.id}`"
          :aria-labelledby="`${id}-view ${id}-name`"
        >
          View it
        </NuxtLink>
      </template>
      <button
        :id="`${id}-more`"
        ref="moreButton"
        type="button"
        class="button more"
        :aria-labelledby="`${id}-more ${id}-name`"
        :aria-expanded="more"
        :aria-controls="`${id}-more-panel`"
        @click="more = !more"
      >
        More actions
      </button>
      <span
        :id="`${id}-more-panel`"
        class="more-panel"
        :class="{ 'more-panel--open': more }"
      >
        <template v-if="!gift.pending">
          <button
            v-if="placing"
            :id="`${id}-tree`"
            type="button"
            class="button"
            :aria-labelledby="`${id}-tree ${id}-name`"
            disabled
          >
            Show it on the tree
          </button>
          <a
            v-else
            :id="`${id}-tree`"
            class="button"
            :href="`/?gift=${gift.id}`"
            :aria-labelledby="`${id}-tree ${id}-name`"
            @click.prevent="focusGift(gift.id)"
          >Show it on the tree</a>
        </template>
        <button
          v-if="!gift.lockedAnonymous"
          :id="`${id}-switch`"
          ref="switchButton"
          type="button"
          class="quiet"
          :aria-labelledby="`${id}-switch ${id}-name`"
          :disabled="busy"
          @click="ask('switch')"
        >
          {{ gift.anonymous ? 'Make public' : 'Make anonymous' }}
        </button>
        <button
          :id="`${id}-remove`"
          ref="removeButton"
          type="button"
          class="button button--danger remove"
          :aria-labelledby="`${id}-remove ${id}-name`"
          :disabled="busy"
          @click="ask('remove')"
        >
          <TreeIcon name="close" />
          Remove
        </button>
      </span>
    </p>
  </AccountRow>
</template>

<style scoped>
.parcel {
  display: block;
  flex: none;
  max-width: none;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  max-width: none;
}

@media (width < 48rem) {
  .more-panel {
    display: none;
  }

  .more-panel--open {
    display: grid;
    flex-basis: 100%;
    gap: 0.5rem;
  }

  .more-panel--open .remove {
    margin-inline-start: 0;
  }
}

@media (width >= 48rem) {
  .more {
    display: none;
  }

  .more-panel {
    display: contents;
  }
}

.remove {
  margin-inline-start: auto;
}

.quiet {
  min-height: 2.75rem;
  padding: 0 0.5rem;
  border: 0;
  background: none;
  color: var(--color-text-soft);
  font-weight: 700;
  text-decoration: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 0.2em;
  cursor: pointer;
}

.quiet:hover {
  color: var(--color-accent-strong);
}

.quiet[disabled] {
  color: var(--color-text-faint);
  cursor: not-allowed;
}

.confirm {
  display: grid;
  gap: 0.5rem;
}

.confirm > p:first-child {
  font-weight: 700;
}
</style>
