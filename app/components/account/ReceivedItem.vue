<script setup lang="ts">
import type { ReceivedGift } from '#shared/utils/account/types'

const props = defineProps<{
  gift: ReceivedGift
  busy?: boolean
}>()

const emit = defineEmits<{
  remove: []
}>()

const id = useId()
const { focusGift } = useTreeFocus()
const confirming = ref(false)
const removeButton = useTemplateRef('removeButton')
const confirmButton = useTemplateRef('confirmButton')

async function ask() {
  confirming.value = true
  await nextTick()
  confirmButton.value?.focus()
}

async function keep() {
  confirming.value = false
  await nextTick()
  removeButton.value?.focus()
}

function confirm() {
  confirming.value = false
  emit('remove')
}

const title = computed(() => {
  const what = props.gift.kind === 'present' ? 'A present' : 'An ornament'
  return props.gift.anonymous ? `${what} from Santa` : `${what} from ${props.gift.from.login}`
})

const day = computed(() => new Date(props.gift.placedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))
</script>

<template>
  <li class="received">
    <span
      :id="`${id}-title`"
      class="visually-hidden"
    >{{ title }}</span>
    <div class="received__art">
      <TreeSprite
        :id="gift.id"
        :kind="gift.kind"
        :scale="3"
      />
    </div>
    <div class="received__tag">
      <TreeTag
        :gift="gift"
        :heading-level="3"
      />
      <p class="received__day">
        On the tree since {{ day }}.
      </p>
      <p class="received__links">
        <NuxtLink
          :id="`${id}-view`"
          :to="`/gift/${gift.id}`"
          :aria-labelledby="`${id}-view ${id}-title`"
        >
          View the gift
        </NuxtLink>
        <a
          :id="`${id}-tree`"
          :href="`/?gift=${gift.id}`"
          :aria-labelledby="`${id}-tree ${id}-title`"
          @click.prevent="focusGift(gift.id)"
        >
          Show it on the tree
        </a>
      </p>
      <div
        v-if="confirming"
        class="received__confirm"
      >
        <p :id="`${id}-confirm-text`">
          Remove this {{ gift.kind }} from the tree? It cannot be placed for you again by the same person.
        </p>
        <p class="received__actions">
          <button
            ref="confirmButton"
            type="button"
            class="button button--danger"
            :aria-describedby="`${id}-confirm-text`"
            :disabled="busy"
            @click="confirm"
          >
            Yes, remove it
          </button>
          <button
            type="button"
            class="button"
            @click="keep"
          >
            Keep it
          </button>
        </p>
      </div>
      <p
        v-else
        class="received__actions"
      >
        <button
          :id="`${id}-remove`"
          ref="removeButton"
          type="button"
          class="button button--danger"
          :aria-labelledby="`${id}-remove ${id}-title`"
          :disabled="busy"
          @click="ask"
        >
          <TreeIcon name="close" />
          Remove
        </button>
      </p>
    </div>
  </li>
</template>

<style scoped>
.received {
  display: grid;
  grid-template-columns: 5.5rem 1fr;
  min-width: 0;
}

.received__art {
  display: grid;
  place-items: end center;
  padding: 0.75rem 0.5rem;
  background:
    linear-gradient(to top, var(--color-text-muted) 0 0.625rem, transparent 0.625rem),
    var(--color-panel-raised);
  border: var(--unit) solid var(--color-ink);
  border-inline-end: 0;
}

.received__tag {
  display: grid;
  align-content: start;
  gap: 0.5rem;
  min-width: 0;
  padding: 0.75rem 1rem 1rem;
  background: var(--color-paper);
  color: var(--color-ink);
  border: var(--unit) solid var(--color-ink);
}

.received__day {
  font-size: 0.875rem;
}

.received__confirm {
  display: grid;
  gap: 0.5rem;
}

.received__confirm > p:first-child {
  font-weight: 700;
}

.received__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.received__actions .button:focus-visible {
  outline-color: var(--color-ink);
}

.received__links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 1rem;
}

.received__links a {
  color: var(--color-alert);
  font-weight: 700;
}

.received__links a:hover {
  color: var(--color-ink);
}

.received__links a:focus-visible {
  outline-color: var(--color-ink);
}
</style>
