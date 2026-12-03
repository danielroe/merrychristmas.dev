<script setup lang="ts">
import type { NuxtError } from '#app'

const { error } = defineProps<{ error: NuxtError }>()

const notFound = computed(() => error.status === 404)
const title = computed(() => notFound.value ? 'Not found' : 'Something went wrong')

useSeoMeta({ title, robots: 'noindex' })
</script>

<template>
  <SiteShell>
    <div class="page error">
      <h1 class="display">
        {{ title }}
      </h1>
      <p v-if="notFound">
        Nothing is at this address. A gift's link stops working once it is removed or switched between public and anonymous.
      </p>
      <p v-else>
        The page could not be loaded. Try again in a moment.
      </p>
      <p class="error__links">
        <NuxtLink
          to="/"
          class="button button--primary"
        >
          Back to the tree
        </NuxtLink>
        <NuxtLink
          to="/gifts"
          class="button"
        >
          Browse every gift
        </NuxtLink>
      </p>
    </div>
  </SiteShell>
</template>

<style scoped>
.error {
  display: grid;
  gap: 1rem;
  align-content: start;
  padding-top: 3rem;
}

.error__links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
</style>
