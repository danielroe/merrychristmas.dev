<script setup lang="ts">
import type { AccountSponsorship } from '#shared/utils/account/types'
import { avatarSources } from '#shared/utils/avatar'

const props = defineProps<{
  sponsorship: AccountSponsorship
  /** Why placing it last failed. */
  error?: string
  /** The anonymous choice made before, kept when the row is shown again. */
  anonymousChoice?: boolean
}>()

const emit = defineEmits<{
  'place': [request: { id: string, anonymous: boolean }]
  'update:anonymous': [anonymous: boolean]
}>()

const id = useId()
const anonymous = ref(props.anonymousChoice === true)

function onAnonymousChange(event: Event) {
  anonymous.value = (event.target as HTMLInputElement).checked
  emit('update:anonymous', anonymous.value)
}

function place() {
  emit('place', { id: props.sponsorship.id, anonymous: props.sponsorship.isPrivate || anonymous.value })
}
</script>

<template>
  <AccountRow :title-id="`${id}-name`">
    <template #art>
      <img
        v-bind="avatarSources(sponsorship.to.avatarUrl, 48)"
        alt=""
        width="48"
        height="48"
        loading="lazy"
      >
    </template>
    <template #title>
      {{ sponsorship.to.login }}
    </template>
    <template #meta>
      Sponsoring since {{ sponsorship.since }}
    </template>
    <template #tags>
      <AccountTag
        v-if="sponsorship.isNew"
        tone="new"
      >
        New this Christmas
      </AccountTag>
      <AccountTag v-if="sponsorship.isOneTimePayment">
        One-time
      </AccountTag>
      <AccountTag v-if="sponsorship.isPrivate">
        <span :id="`${id}-private`">Private on GitHub</span>
      </AccountTag>
    </template>
    <p
      v-if="error"
      class="refused"
    >
      {{ error }}
    </p>
    <p
      v-if="sponsorship.declined"
      class="declined"
    >
      {{ sponsorship.to.login }} removed this present from the tree, so it cannot be placed again.
    </p>
    <p
      v-else
      class="actions"
    >
      <span class="choice">
        <input
          :id="`${id}-anonymous`"
          type="checkbox"
          :checked="sponsorship.isPrivate || anonymous"
          :disabled="sponsorship.isPrivate"
          :aria-describedby="sponsorship.isPrivate ? `${id}-private ${id}-anonymous-hint` : anonymous ? `${id}-anonymous-hint` : undefined"
          @change="onAnonymousChange"
        >
        <label :for="`${id}-anonymous`">Place anonymously</label>
      </span>
      <span
        :id="`${id}-anonymous-hint`"
        class="hint"
        :hidden="!(sponsorship.isPrivate || anonymous)"
      >It will show {{ sponsorship.to.login }}’s name and not yours.</span>
      <button
        :id="`${id}-place`"
        type="button"
        class="button button--primary"
        :aria-labelledby="`${id}-place ${id}-name`"
        data-place
        @click="place"
      >
        Place under the tree
      </button>
    </p>
  </AccountRow>
</template>

<style scoped>
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem 1.25rem;
  min-height: 2.75rem;
  max-width: none;
}

.choice {
  display: inline-flex;
  gap: 0.5rem;
  align-items: center;
  min-height: 2.75rem;
}

.declined {
  color: var(--color-text-soft);
}

.refused {
  font-weight: 700;
}

.hint {
  flex-basis: 100%;
  order: 1;
  color: var(--color-text-soft);
  font-size: 0.9375rem;
}

.hint[hidden] {
  display: none;
}

input[type='checkbox'] {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin: 0;
}
</style>
