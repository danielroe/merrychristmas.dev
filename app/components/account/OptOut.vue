<script setup lang="ts">
const props = defineProps<{
  optedOut: boolean
  busy: boolean
}>()

const emit = defineEmits<{
  change: [optedOut: boolean]
}>()

const id = useId()
const confirming = ref(false)
const toggle = useTemplateRef('toggle')
const confirmButton = useTemplateRef('confirmButton')

async function onChange(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  if (!checked) {
    emit('change', false)
    return
  }
  ;(event.target as HTMLInputElement).checked = false
  confirming.value = true
  await nextTick()
  confirmButton.value?.focus()
}

async function keep() {
  confirming.value = false
  await nextTick()
  toggle.value?.focus()
}

async function confirm() {
  confirming.value = false
  emit('change', true)
  await nextTick()
  toggle.value?.focus()
}
</script>

<template>
  <div class="opt-out">
    <p class="opt-out__switch">
      <input
        :id="`${id}-switch`"
        ref="toggle"
        type="checkbox"
        role="switch"
        :checked="props.optedOut"
        :disabled="confirming"
        :aria-describedby="`${id}-description`"
        @change="onChange"
      >
      <label :for="`${id}-switch`">No gifts for me</label>
    </p>
    <p
      :id="`${id}-description`"
      class="opt-out__description"
    >
      <template v-if="props.optedOut">
        Nobody can place a present or hang an ornament for you. Turn it off to allow gifts again. Gifts already removed do not come back.
      </template>
      <template v-else>
        Removes every gift for you and refuses new ones.
      </template>
    </p>
    <div
      v-if="confirming"
      class="opt-out__confirm"
    >
      <p :id="`${id}-confirm-text`">
        Remove every gift for you, and refuse new ones?
      </p>
      <p class="opt-out__actions">
        <button
          ref="confirmButton"
          type="button"
          class="button button--danger"
          :aria-describedby="`${id}-confirm-text`"
          :disabled="busy"
          @click="confirm"
        >
          Yes, remove them
        </button>
        <button
          type="button"
          class="button"
          @click="keep"
        >
          Keep them
        </button>
      </p>
    </div>
  </div>
</template>

<style scoped>
.opt-out {
  display: grid;
  gap: 0.375rem;
}

.opt-out__switch {
  display: inline-flex;
  gap: 0.5rem;
  align-items: center;
  min-height: 2.75rem;
  font-weight: 700;
}

.opt-out__switch input {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
}

.opt-out__description {
  color: var(--color-text-soft);
  font-size: 0.9375rem;
}

.opt-out__confirm {
  display: grid;
  gap: 0.5rem;
}

.opt-out__confirm > p:first-child {
  font-weight: 700;
}

.opt-out__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
