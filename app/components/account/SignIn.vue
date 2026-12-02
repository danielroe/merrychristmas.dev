<script setup lang="ts">
import { signInHref } from '#shared/utils/account/sign-in'

const route = useRoute()

defineProps<{
  /** What signing in lets the visitor do here. */
  reason: string
  failed?: boolean
}>()
</script>

<template>
  <section
    class="sign-in frame"
    aria-labelledby="sign-in-heading"
  >
    <h2 id="sign-in-heading">
      Sign in with GitHub
    </h2>
    <p
      v-if="failed"
      role="alert"
    >
      Sign-in did not finish. Try again.
    </p>
    <p>{{ reason }}</p>
    <p>
      We only ask to read your profile and sponsorships. We cannot see private repositories or change anything on GitHub.
    </p>
    <p>
      <a
        :href="signInHref(route.path)"
        class="button button--primary"
      >Sign in with GitHub</a>
    </p>
  </section>
</template>

<style scoped>
.sign-in {
  display: grid;
  gap: 0.75rem;
  justify-items: start;
  max-width: 40rem;
  padding: 1.25rem 1.5rem 1.5rem;
}

h2 {
  font-family: var(--font-display);
  font-size: 2rem;
}

p:not(:last-child) {
  color: var(--color-text-soft);
}

[role='alert'] {
  color: var(--color-text);
  font-weight: 700;
}
</style>
