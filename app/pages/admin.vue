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
const refusals = computed(() => data.value?.refusals ?? [])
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

function setBanned(account: { id: number, login: string }, banned: boolean) {
  return change(`ban:${account.id}`, () => $fetch(`/api/admin/bans/${account.id}`, { method: 'PUT', body: { banned } }), banned ? `Banned ${account.login} and hid their messages.` : `Lifted the ban on ${account.login}. Their hidden messages stay hidden.`)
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
              @click="setBanned(message.from, !message.from.banned)"
            >
              {{ message.from.banned ? `Lift the ban on ${message.from.login}` : `Ban ${message.from.login}` }}
            </button>
          </p>
        </li>
      </ul>
    </template>

    <section
      class="admin__refusals"
      aria-labelledby="refusals-heading"
    >
      <h2 id="refusals-heading">
        Refused messages
      </h2>
      <p class="admin__lead">
        Senders whose messages the model refused, most refusals first. The messages themselves are not kept.
      </p>
      <p v-if="refusals.length === 0">
        The model has not refused any messages yet.
      </p>
      <ul
        v-else
        class="admin__items"
      >
        <li
          v-for="account in refusals"
          :key="account.id"
          class="admin__item frame"
        >
          <p :id="`refusals-${account.id}`">
            <a :href="`https://github.com/${encodeURIComponent(account.login)}`">{{ account.login }}</a>:
            {{ account.count }} refused, the latest on {{ placed.format(new Date(account.lastRefusedAt)) }} UTC.
          </p>
          <ul
            v-if="account.banned"
            class="admin__tags"
          >
            <AccountTag>Sender banned</AccountTag>
          </ul>
          <p class="admin__actions">
            <button
              type="button"
              class="button"
              :class="account.banned ? undefined : 'button--danger'"
              :aria-describedby="`refusals-${account.id}`"
              :disabled="busy !== null"
              @click="setBanned(account, !account.banned)"
            >
              {{ account.banned ? `Lift the ban on ${account.login}` : `Ban ${account.login}` }}
            </button>
          </p>
        </li>
      </ul>
    </section>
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

.admin__refusals {
  display: grid;
  gap: 1rem;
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
