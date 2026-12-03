<script setup lang="ts">
import { CUSTOM_MESSAGE_MAX_LENGTH, customMessageProblem, normaliseCustomMessage, ORNAMENT_MESSAGES } from '#shared/utils/ornament-messages'
import type { OrnamentMessageKey } from '#shared/utils/ornament-messages'

const props = defineProps<{
  to: string
}>()

const emit = defineEmits<{
  hung: [id: string, anonymous: boolean]
}>()

const id = useId()
const hang = useAccountOrnament()
const customAllowed = useRuntimeConfig().public.customMessages
const message = ref<OrnamentMessageKey | 'custom' | ''>('')
const customText = ref('')
const customInput = useTemplateRef('customInput')
const anonymous = ref(false)
const custom = computed(() => message.value === 'custom')
const submitting = ref(false)
const error = ref('')
const existingId = ref<string | null>(null)
const errorText = useTemplateRef('errorText')

const options = Object.entries(ORNAMENT_MESSAGES) as [OrnamentMessageKey, string][]
const customLength = computed(() => [...customText.value].length)

watch(custom, async (chosen) => {
  if (!chosen) return
  anonymous.value = false
  await nextTick()
  customInput.value?.focus()
})

async function submit() {
  error.value = ''
  existingId.value = null
  if (!message.value) {
    error.value = 'Choose a message for the ornament.'
    document.getElementById(`${id}-${options[0]![0]}`)?.focus()
    return
  }
  const text = normaliseCustomMessage(customText.value)
  if (custom.value) {
    const problem = customMessageProblem(text)
    if (problem) {
      error.value = problem
      customInput.value?.focus()
      return
    }
  }
  submitting.value = true
  try {
    const result = await hang(message.value === 'custom'
      ? { to: props.to, customMessage: text, anonymous: false }
      : { to: props.to, message: message.value, anonymous: anonymous.value })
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
      <template v-if="customAllowed">
        <p class="choice">
          <input
            :id="`${id}-custom`"
            v-model="message"
            type="radio"
            :name="`${id}-message`"
            value="custom"
            required
            :aria-invalid="error && !message ? 'true' : undefined"
          >
          <label :for="`${id}-custom`">Write your own</label>
        </p>
        <p
          v-if="custom"
          class="custom"
        >
          <label
            :for="`${id}-custom-text`"
            class="visually-hidden"
          >Your message</label>
          <textarea
            :id="`${id}-custom-text`"
            ref="customInput"
            v-model="customText"
            rows="3"
            :maxlength="CUSTOM_MESSAGE_MAX_LENGTH * 2"
            :aria-describedby="error && !existingId ? `${id}-custom-hint ${id}-error` : `${id}-custom-hint`"
            :aria-invalid="error && custom ? 'true' : undefined"
          />
          <span
            :id="`${id}-custom-hint`"
            class="hint"
          >
            {{ customLength }} of {{ CUSTOM_MESSAGE_MAX_LENGTH }} characters. It shows with your name, once a model checks that it is a kind thank-you. No links or mentions.
          </span>
        </p>
      </template>
    </fieldset>
    <p class="choice">
      <input
        :id="`${id}-anonymous`"
        v-model="anonymous"
        type="checkbox"
        :disabled="custom"
        :aria-describedby="`${id}-anonymous-hint`"
      >
      <label :for="`${id}-anonymous`">Hang it anonymously</label>
    </p>
    <p
      :id="`${id}-anonymous-hint`"
      class="hint"
    >
      <template v-if="custom">
        An ornament with your own message carries your name. Choose one of ours to hang it anonymously.
      </template>
      <template v-else>
        An anonymous ornament shows their name and not yours. You can change this later on your page.
      </template>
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

.custom {
  display: grid;
  gap: 0.25rem;
  margin-inline-start: 1.75rem;
}

textarea {
  inline-size: 100%;
  min-height: 2.75rem;
  padding: 0.375rem 0.75rem;
  border: 2px solid var(--color-text-muted);
  border-radius: 0;
  background: var(--color-page);
  color: var(--color-text);
  font: inherit;
  font-size: max(1rem, 1em);
  resize: vertical;
}

textarea:focus-visible {
  outline-offset: 0;
  border-color: var(--color-accent-strong);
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
