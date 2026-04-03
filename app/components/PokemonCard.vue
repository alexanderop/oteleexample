<script setup lang="ts">
defineProps<{
  id: number
  name: string
  spriteUrl: string
  types?: string[]
}>()
</script>

<template>
  <NuxtLink
    :to="`/pokemon/${id}`"
    block rounded-lg border="~ gray-200 dark:gray-700" p-4
    hover:border-teal-500 hover:shadow-md transition-all
    text-center
  >
    <img
      :src="spriteUrl"
      :alt="name"
      w-24 h-24 mx-auto
      image-rendering-pixelated
    >
    <p mt-2 font-semibold capitalize>
      {{ name }}
    </p>
    <p text-xs opacity-50>
      #{{ String(id).padStart(3, '0') }}
    </p>
    <div v-if="types" mt-1 flex gap-1 justify-center>
      <span
        v-for="type in types"
        :key="type"
        text-xs px-2 py-0.5 rounded-full
        bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200
        capitalize
      >
        {{ type }}
      </span>
    </div>
  </NuxtLink>
</template>
