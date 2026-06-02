<script setup lang="ts">
defineProps<{
  centered?: boolean
}>()
</script>

<template>
  <main
    class="min-h-screen bg-gradient-to-br from-blue-50 via-white to-blue-100 px-4 py-6 sm:px-6"
    :class="{ 'flex items-center justify-center': centered }"
  >
    <slot />
  </main>
</template>
