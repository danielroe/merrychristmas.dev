<script setup lang="ts">
const description = 'What merrychristmas.dev stores, what an anonymous gift hides, and how to remove a gift for you.'
useSeoMeta({
  title: 'Privacy and removal',
  description,
  ogDescription: description,
})

const contact = useRuntimeConfig().public.removalContact
</script>

<template>
  <div class="page prose">
    <h1 class="display">
      Privacy and removal
    </h1>

    <section aria-labelledby="sign-in-heading">
      <h2 id="sign-in-heading">
        Signing in
      </h2>
      <p>
        Signing in with GitHub gives the site read-only access to your profile.
        Your account ID, login and avatar are kept in an encrypted cookie, with a GitHub token the site uses to read from GitHub for you.
        Signing in on its own saves nothing to the database. The token is never saved to the database. Signing out deletes the cookie.
      </p>
    </section>

    <section aria-labelledby="gifts-heading">
      <h2 id="gifts-heading">
        Presents and ornaments
      </h2>
      <p>
        For each gift, the site stores the GitHub account (ID, login and avatar) of the person who sent it and the person it is for, whether it is anonymous, and when it was placed.
        A present also keeps the year the sponsorship started. An ornament keeps its message.
      </p>
      <p>
        A sponsorship's amount is added to a running total when its present is placed. The amount is not stored with the gift or with your account.
      </p>
      <p>
        To suggest who to mention when you share a gift, the site keeps the Bluesky and X handles listed on the recipient's public GitHub profile.
      </p>
      <p>
        Every present you place that is not anonymous also appears on a page of its own at <code>/from/&lt;your GitHub login&gt;</code>, which lists the people you sponsor under the tree and has a share image of the presents. To show whose presents they are, the site also keeps your account ID, login and avatar outside the cookie, from the moment you place such a present. The page is headed by the login and avatar your account had when you last placed one, so a link with an older login stops working when you place your next public present, or make an anonymous one public. Anonymous presents are never on it, and the page is hidden from search engines. If none of your presents is public, the page and its image do not exist. The image is drawn again when the presents on the page change.
      </p>
    </section>

    <section aria-labelledby="messages-heading">
      <h2 id="messages-heading">
        Writing your own message
      </h2>
      <p>
        A message you write for an ornament is sent to a model run by Baseten, through Vercel AI Gateway, which checks that it is kind.
        If it passes, the message is stored with the model's score, and the site's admins can read it and hide it.
      </p>
      <p>
        A message that does not pass is not stored, but the site counts how many your account has had turned down. If admins stop an account from writing its own messages, its account ID is kept.
      </p>
    </section>

    <section aria-labelledby="anonymous-heading">
      <h2 id="anonymous-heading">
        Anonymous gifts
      </h2>
      <p>
        An anonymous gift names the person it is for and says it is from Santa.
        Your name is not shown on the tree, in the list, on the gift's page or in its share image, and neither is the year your sponsorship started.
        A private sponsorship can only be placed anonymously.
      </p>
      <p>
        An anonymous gift appears at a random time between one and six hours after you place it, so the time it appears does not point to you.
        The person it is for sees the gift and the day it appeared, but not who sent it.
        The site still records who placed it, so you can change or remove it later.
      </p>
      <p>
        Making a gift anonymous gives it a new link, and the old link and share image stop working at once. An ornament with your own message switches to one of the site's messages.
        A share image that Bluesky, X or anyone else has already fetched cannot be recalled.
      </p>
    </section>

    <section aria-labelledby="page-heading">
      <h2 id="page-heading">
        A page for each recipient
      </h2>
      <p>
        Every recipient with public gifts has a page at /to/&lt;their GitHub login&gt;, listing the presents and ornaments for them and how many of each.
        It follows the same rules as the tree: an anonymous gift names Santa, a removed gift stops showing at once, and a message of the sender's own shows only while the site shows those messages.
      </p>
      <p>
        The page disappears when they have no public gifts left, including after they turn gifts off, and a login written in a different case finds the same page.
      </p>
    </section>

    <section aria-labelledby="removal-heading">
      <h2 id="removal-heading">
        Removing a gift for you
      </h2>
      <p>
        Sign in and open <NuxtLink to="/me">your gifts</NuxtLink>. Under “Gifts for you”, you can remove any present or ornament on the tree for you, and it disappears at once.
        The site keeps a record of the removed gift so the same person cannot place it for you again, and its sender sees that you removed it.
      </p>
      <p>
        To refuse every gift, turn on “No gifts for me” in the same place. This removes every gift for you, including ones not yet on the tree, and keeps your account ID so new ones are refused.
        If you turn it off again, gifts can be placed for you again, including the ones it removed.
      </p>
      <p>
        For a gift to an organisation, email <a :href="`mailto:${contact}`">{{ contact }}</a> with a link to its page.
      </p>
    </section>

    <section aria-labelledby="discover-heading">
      <h2 id="discover-heading">
        Discovering who you depend on
      </h2>
      <p>
        Lockfiles are not stored. One you paste is read in your browser, and one from your repositories is read through the site without being kept. Only package names are sent for a scan, and scans are not stored against you.
      </p>
      <p>
        Public details about packages, repositories and their contributors are shared between everyone's scans, and are looked up again after up to 14 days.
      </p>
      <p>
        A scan's share card carries its numbers, and whichever name, repository and people you leave on it, in its own link. It can only name people you thanked in public, and a card without your name names nobody. The site keeps nothing of the card, so anyone with the link can read what is on it, and a link you have shared cannot be recalled.
      </p>
    </section>

    <section aria-labelledby="visits-heading">
      <h2 id="visits-heading">
        Counting visits
      </h2>
      <p>
        Visits are counted with Vercel Web Analytics, which sets no cookies.
        Each page view records the page, the site you came from, and your country, browser, operating system and device type.
        Every gift page counts as the same page, and so does every sender's page of presents, and nothing about your account is sent.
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
