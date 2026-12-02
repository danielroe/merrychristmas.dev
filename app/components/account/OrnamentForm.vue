<script setup lang="ts">
import { ORNAMENT_MESSAGES } from '#shared/utils/ornament-messages'
import type { OrnamentMessageKey } from '#shared/utils/ornament-messages'

const props = defineProps<{
  to: string
}>()

const emit = defineEmits<{
  hung: [id: string, anonymous: boolean]
}>()

const id = useId()
const hang = useAccountOrnament()
const message = ref<OrnamentMessageKey | ''>('')
const anonymous = ref(false)
const submitting = ref(false)
const error = ref('')
const existingId = ref<string | null>(null)
const errorText = useTemplateRef('errorText')

const options = Object.entries(ORNAMENT_MESSAGES) as [OrnamentMessageKey, string][]

async function submit() {
  error.value = ''
  existingId.value = null
  if (!message.value) {
    error.value = 'Choose a message for the ornament.'
    document.getElementById(`${id}-${options[0]![0]}`)?.focus()
    return
  }
  submitting.value = true
  try {
    const result = await hang({ to: props.to, message: message.value, anonymous: anonymous.value })
    emit('hung', result.id, anonymous.value)
  }
  catch (failure) {
    const data = (failure as { data?: { data?: { id?: unknown } } }).data
    existingId.value = typeof data?.data?.id === 'string' ? data.data.id : null
    error.value = useAccountErrorMessage(failure, 'The ornament could not be hung. Try again.')
    await nextTick()
    errorText.value?.focus()
  }
  finally {
    submitting.value = false
  }
}
</script>

<template>
  <form
    class="ornament-form"
    :aria-labelledby="`${id}-title`"
    novalidate
    @submit.prevent="submit"
  >
    <p :id="`${id}-title`">
      <strong>Hang an ornament for {{ to }}</strong>
    </p>
    <fieldset :aria-describedby="error && !existingId ? `${id}-error` : undefined">
      <legend>Message</legend>
      <p
        v-for="[key, text] in options"
        :key="key"
        class="choice"
      >
        <input
          :id="`${id}-${key}`"
          v-model="message"
          type="radio"
          :name="`${id}-message`"
          :value="key"
          required
          :aria-invalid="error && !message ? 'true' : undefined"
        >
        <label :for="`${id}-${key}`">{{ text }}</label>
      </p>
    </fieldset>
    <p class="choice">
      <input
        :id="`${id}-anonymous`"
        v-model="anonymous"
        type="checkbox"
        :aria-describedby="`${id}-anonymous-hint`"
      >
      <label :for="`${id}-anonymous`">Hang it anonymously</label>
    </p>
    <p
      :id="`${id}-anonymous-hint`"
      class="hint"
    >
      An anonymous ornament shows their name and not yours. You can change this later on your page.
    </p>
    <p
      v-if="error"
      :id="`${id}-error`"
      ref="errorText"
      role="alert"
      tabindex="-1"
    >
      {{ error }}
      <NuxtLink
        v-if="existingId"
        :to="`/gift/${existingId}`"
      >
        View your ornament for {{ to }}
      </NuxtLink>
    </p>
    <p>
      <button
        type="submit"
        class="button button--primary"
        :disabled="submitting"
      >
        Hang the ornament
      </button>
    </p>
  </form>
</template>

<style scoped>
.ornament-form {
  display: grid;
  gap: 0.75rem;
  margin-top: 0.25rem;
  padding: 1rem;
  background: var(--color-panel-raised);
  border: 2px solid var(--color-line);
}

fieldset {
  margin: 0;
  padding: 0.5rem 0.75rem 0.75rem;
  border: 2px solid var(--color-line);
}

legend {
  padding-inline: 0.25rem;
  font-weight: 700;
}

.choice {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  min-height: 2.25rem;
}

input[type='radio'],
input[type='checkbox'] {
  flex: none;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
}

.hint {
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

[role='alert'] {
  font-weight: 700;
}
</style>
