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
    border="~ gray-200 dark:gray-700"

    p-4 text-center rounded-lg block transition-all hover:border-teal-500 hover:shadow-md
  >
    <img
      :src="spriteUrl"
      :alt="name"

      image-rendering-pixelated mx-auto h-24 w-24
    >
    <p font-semibold mt-2 capitalize>
      {{ name }}
    </p>
    <p text-xs opacity-50>
      #{{ String(id).padStart(3, '0') }}
    </p>
    <div v-if="types" mt-1 flex gap-1 justify-center>
      <span
        v-for="type in types"
        :key="type"

        text-xs text-teal-800 px-2 py-0.5 rounded-full bg-teal-100 capitalize dark:text-teal-200 dark:bg-teal-900
      >
        {{ type }}
      </span>
    </div>
  </NuxtLink>
</template>
