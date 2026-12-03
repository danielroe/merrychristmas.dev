<script setup lang="ts">
import type { ModeratedMessage, ModeratedMessages } from '#shared/utils/account/types'

useSeoMeta({ title: 'Ornament messages', robots: 'noindex' })

const { data, error, refresh } = await useFetch<ModeratedMessages>('/api/admin/messages', { key: 'admin-messages' })
if (error.value) {
  throw createError({ status: error.value.status === 404 ? 404 : 500, fatal: true })
}

const busy = ref<string | null>(null)
const status = ref('')
const failure = ref('')
const placed = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })
const percent = new Intl.NumberFormat('en-GB', { style: 'percent', maximumFractionDigits: 1 })

const messages = computed(() => data.value?.messages ?? [])
const shown = computed(() => messages.value.filter(m => !m.hidden).length)

async function change(key: string, request: () => Promise<unknown>, done: string) {
  busy.value = key
  failure.value = ''
  status.value = ''
  try {
    await request()
    await refresh()
    status.value = done
  }
  catch (cause) {
    failure.value = useAccountErrorMessage(cause, 'The change could not be saved. Try again.')
  }
  finally {
    busy.value = null
  }
}

function setHidden(message: ModeratedMessage, hidden: boolean) {
  return change(message.id, () => $fetch(`/api/admin/messages/${message.id}`, { method: 'PATCH', body: { hidden } }), hidden ? `Hid the message from ${message.from.login}.` : `Showing the message from ${message.from.login} again.`)
}

function setBanned(message: ModeratedMessage, banned: boolean) {
  return change(`ban:${message.from.id}`, () => $fetch(`/api/admin/bans/${message.from.id}`, { method: 'PUT', body: { banned } }), banned ? `Banned ${message.from.login} and hid their messages.` : `Lifted the ban on ${message.from.login}. Their hidden messages stay hidden.`)
}
</script>

<template>
  <div class="page admin">
    <div class="admin__header">
      <h1 class="display">
        Ornament messages
      </h1>
      <p class="admin__lead">
        Every message a sender wrote themselves, newest first.
        Writing them is <strong>{{ data?.enabled ? 'on' : 'off' }}</strong>{{ data?.enabled ? '' : ', so the tree shows each ornament’s preset instead' }}.
        Banning a sender hides every message they wrote and stops them writing more.
      </p>
      <p
        class="admin__status"
        role="status"
      >
        {{ status }}
      </p>
      <p
        v-if="failure"
        role="alert"
      >
        {{ failure }}
      </p>
    </div>

    <p v-if="messages.length === 0">
      No one has written their own message yet.
    </p>
    <template v-else>
      <p>{{ messages.length }} {{ messages.length === 1 ? 'message' : 'messages' }}, {{ shown }} shown.</p>
      <ul class="admin__items">
        <li
          v-for="message in messages"
          :key="message.id"
          class="admin__item frame"
          :class="{ 'admin__item--hidden': message.hidden }"
        >
          <blockquote :id="`message-${message.id}`">
            “{{ message.text }}”
          </blockquote>
          <p class="admin__meta">
            From <a :href="`https://github.com/${encodeURIComponent(message.from.login)}`">{{ message.from.login }}</a>
            to <a :href="`https://github.com/${encodeURIComponent(message.to.login)}`">{{ message.to.login }}</a>,
            {{ placed.format(new Date(message.placedAt)) }} UTC.
            Kindness score {{ percent.format(message.score) }}.
          </p>
          <ul class="admin__tags">
            <AccountTag v-if="message.hidden">
              Hidden
            </AccountTag>
            <AccountTag v-if="message.from.banned">
              Sender banned
            </AccountTag>
            <AccountTag
              v-if="!message.published"
              tone="waiting"
            >
              Not public yet
            </AccountTag>
          </ul>
          <p class="admin__actions">
            <NuxtLink
              v-if="message.published"
              class="button"
              :to="`/gift/${message.id}`"
            >
              View it
            </NuxtLink>
            <button
              type="button"
              class="button"
              :class="message.hidden ? 'button--primary' : 'button--danger'"
              :aria-describedby="`message-${message.id}`"
              :disabled="busy !== null"
              @click="setHidden(message, !message.hidden)"
            >
              {{ message.hidden ? 'Show it' : 'Hide it' }}
            </button>
            <button
              type="button"
              class="button"
              :class="message.from.banned ? undefined : 'button--danger'"
              :disabled="busy !== null"
              @click="setBanned(message, !message.from.banned)"
            >
              {{ message.from.banned ? `Lift the ban on ${message.from.login}` : `Ban ${message.from.login}` }}
            </button>
          </p>
        </li>
      </ul>
    </template>
  </div>
</template>

<style scoped>
.admin {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1.5rem;
  max-width: 60rem;
}

.admin__header {
  display: grid;
  gap: 0.5rem;
  padding-top: 1rem;
}

.admin__lead,
.admin__meta {
  color: var(--color-text-soft);
}

.admin__status:empty {
  display: none;
}

.admin__items,
.admin__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.admin__items {
  display: grid;
  gap: 1rem;
}

.admin__item {
  display: grid;
  gap: 0.5rem;
  padding: 1rem;
}

.admin__item--hidden blockquote {
  color: var(--color-text-muted);
  text-decoration: line-through;
}

blockquote {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
  overflow-wrap: anywhere;
}

.admin__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
