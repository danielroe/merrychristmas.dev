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

const name = computed(() => `${props.gift.kind} for ${props.gift.to.login}`)
</script>

<template>
  <GiftCard
    :gift="gift"
    :heading-level="3"
  >
    <template #actions>
      <button
        v-if="!confirming"
        ref="removeButton"
        type="button"
        class="button button--danger remove"
        :aria-label="`Remove the ${name}`"
        :disabled="busy"
        @click="ask"
      >
        <TreeIcon name="close" />
        Remove
      </button>
    </template>
    <div
      v-if="confirming"
      class="confirm"
    >
      <p :id="`${id}-confirm-text`">
        Remove the {{ name }} from the tree? It cannot be placed for you again by the same person.
      </p>
      <p class="actions">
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
  </GiftCard>
</template>

<style scoped>
.remove {
  margin-inline-start: auto;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.confirm {
  display: grid;
  gap: 0.5rem;
}

.confirm > p:first-child {
  font-weight: 700;
}
</style>
