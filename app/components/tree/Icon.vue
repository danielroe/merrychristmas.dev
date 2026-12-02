<script setup lang="ts">
const { name } = defineProps<{
  name: 'plus' | 'minus' | 'fit' | 'pause' | 'play' | 'close' | 'previous' | 'next'
}>()

const PATHS: Record<typeof name, string> = {
  plus: 'M3 1h2v2h2v2H5v2H3V5H1V3h2z',
  minus: 'M1 3h6v2H1z',
  fit: 'M0 0h3v1H1v2H0zM5 0h3v3H7V1H5zM0 5h1v2h2v1H0zM7 5h1v3H5V7h2zM3 3h2v2H3z',
  pause: 'M1 1h2v6H1zM5 1h2v6H5z',
  play: 'M2 0h1v8H2zM3 1h1v6H3zM4 2h1v4H4zM5 3h1v2H5z',
  close: 'M1 1h1v1H1zM2 2h1v1H2zM3 3h2v2H3zM5 2h1v1H5zM6 1h1v1H6zM2 5h1v1H2zM1 6h1v1H1zM5 5h1v1H5zM6 6h1v1H6z',
  previous: 'M5 1h1v6H5zM4 2h1v4H4zM3 3h1v2H3z',
  next: 'M2 1h1v6H2zM3 2h1v4H3zM4 3h1v2H4z',
}
</script>

<template>
  <svg
    class="tree-icon"
    viewBox="0 0 8 8"
    width="24"
    height="24"
    shape-rendering="crispEdges"
    aria-hidden="true"
    focusable="false"
  >
    <path
      fill="currentColor"
      :d="PATHS[name]"
    />
  </svg>
</template>
