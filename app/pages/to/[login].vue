<script setup lang="ts">
import { isGitHubLogin } from '#shared/utils/account/validation'

definePageMeta({ key: route => route.fullPath.split('?')[0]! })

const route = useRoute()
const login = computed(() => String(route.params.login))

if (!isGitHubLogin(login.value)) {
  throw createError({ status: 404, statusText: 'Recipient not found', fatal: true })
}
</script>

<template>
  <PersonGifts :login="login" />
</template>
