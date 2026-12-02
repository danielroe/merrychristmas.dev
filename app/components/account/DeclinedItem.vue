<script setup lang="ts">
defineProps<{
  login: string
}>()

const id = useId()
</script>

<template>
  <AccountRow :title-id="`${id}-name`">
    <template #title>
      Ornament for {{ login }}
    </template>
    <p class="declined">
      {{ login }} removed it from the tree, so you cannot hang another.
    </p>
  </AccountRow>
</template>

<style scoped>
.declined {
  color: var(--color-text-soft);
}
</style>
