<script setup lang="ts">
definePageMeta({
  layout: 'default',
})

navigateTo('/pokemon', { redirectCode: 302 })
</script>

<template>
  <div>
    <p>Redirecting to Pokemon list...</p>
  </div>
</template>
