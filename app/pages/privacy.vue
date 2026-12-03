<script setup lang="ts">
useSeoMeta({
  title: 'Privacy and removal',
  description: 'What merrychristmas.dev stores, what an anonymous gift hides, and how to remove a gift for you.',
})

const contact = useRuntimeConfig().public.removalContact
</script>

<template>
  <div class="page prose">
    <h1 class="display">
      Privacy and removal
    </h1>

    <section aria-labelledby="stored-heading">
      <h2 id="stored-heading">
        What this site stores
      </h2>
      <p>
        When you sign in with GitHub, your account ID, login and avatar are kept in an encrypted cookie, with the token GitHub issues for the session.
        The token is never written to the database. Signing out deletes the cookie.
      </p>
      <p>
        For each present or ornament, the site stores the GitHub account of the sender and of the recipient, whether it is public or anonymous, when it was placed, and either the year the sponsorship started or the ornament's message.
        If you write your own message, it is sent to a model on Vercel AI Gateway, run by Baseten, which checks that it is kind before it is hung. The site keeps how sure the model was, and the site's admins can read and hide it.
        When a sponsorship is placed, its amount is added to a running total. No amount is kept with a gift or an account.
      </p>
      <p>
        Every public present you place also appears on a page of its own at <code>/from/&lt;your login&gt;</code>, which lists the people you sponsor under the tree and has a share image of the presents. Anonymous presents are never on it, and the page is hidden from search engines.
        If none of your presents is public, the page and its image do not exist.
      </p>
      <p>
        If you remove a gift for you, the site keeps a coded record of it, so the same person cannot place it again. If you turn gifts off, it keeps your account ID.
      </p>
      <p>
        A lockfile you paste is read in your browser. Only package names are sent, and scans are not stored against you.
        Public details about repositories and their contributors are kept for up to 14 days and shared between scans.
      </p>
    </section>

    <section aria-labelledby="visits-heading">
      <h2 id="visits-heading">
        Counting visits
      </h2>
      <p>
        Visits are counted with Vercel Web Analytics, which sets no cookies.
        Each page view records the page, the site you came from, and your country, browser, operating system and device type.
        Every gift page counts as the same page, as does every page of presents from one sender, and nothing about your account is sent.
      </p>
    </section>

    <section aria-labelledby="anonymous-heading">
      <h2 id="anonymous-heading">
        What anonymous hides
      </h2>
      <p>
        An anonymous gift names the person it is for, and says it is from Santa. Your name is not on the tree, in the list, on its page or in its share image.
        It hides when your sponsorship started, and it appears between one and six hours after you place it, so the time does not point to you.
      </p>
      <p>
        The person it is for sees the gift and the day it appeared, but not who sent it.
        The site still knows who placed it, so you can change or remove it.
      </p>
      <p>
        Switching a gift to anonymous gives it a new link and stops the old link and image at once.
        A share image that Bluesky, X or anyone else has already fetched cannot be recalled.
      </p>
    </section>

    <section aria-labelledby="removal-heading">
      <h2 id="removal-heading">
        Removing a gift
      </h2>
      <p>
        If a present or ornament for you is on the tree and you want it gone, sign in and remove it under “Gifts for you” on your page. It disappears at once, and the same person cannot place it for you again.
        To refuse every gift, turn on “No gifts for me” there.
      </p>
      <p>
        For a gift to an organisation, email <a :href="`mailto:${contact}`">{{ contact }}</a> with a link to its page.
      </p>
    </section>

    <section aria-labelledby="trademarks-heading">
      <h2 id="trademarks-heading">
        Trademarks
      </h2>
      <p>
        Vercel, the Vercel design, Next.js and related marks, designs and logos are trademarks or registered trademarks of Vercel, Inc. or its affiliates in the US and other countries.
      </p>
    </section>
  </div>
</template>

<style scoped>
.prose {
  display: grid;
  gap: 2rem;
  max-width: calc(var(--measure) + 2rem);
}

.prose section {
  display: grid;
  gap: 0.75rem;
}

.prose h2 {
  font-family: var(--font-display);
  font-size: 2rem;
}

.prose a {
  overflow-wrap: anywhere;
}
</style>
