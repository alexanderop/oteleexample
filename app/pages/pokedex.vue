<script setup lang="ts">
definePageMeta({
  layout: 'default',
})

const { data, refresh } = useFavorites()
const { removeFavorite, isPending } = useFavoriteToggle()

async function handleRemove(pokemonId: number) {
  await removeFavorite(pokemonId)
  await refresh()
}
</script>

<template>
  <div>
    <h1 text-3xl font-bold mb-6>
      My Pokedex
    </h1>

    <div v-if="!data?.favorites?.length" text-lg opacity-50>
      <p mb-2>
        No favorites yet!
      </p>
      <NuxtLink to="/pokemon" class="btn">
        Browse Pokemon
      </NuxtLink>
    </div>

    <template v-else>
      <div grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4>
        <div
          v-for="fav in data!.favorites"
          :key="fav.pokemonId"
          rounded-lg border="~ gray-200 dark:gray-700" p-4 text-center
        >
          <NuxtLink :to="`/pokemon/${fav.pokemonId}`">
            <img
              :src="fav.spriteUrl"
              :alt="fav.name"
              w-24 h-24 mx-auto
              image-rendering-pixelated
            >
            <p mt-2 font-semibold capitalize>
              {{ fav.name }}
            </p>
          </NuxtLink>
          <button
            mt-2 text-sm opacity-75 hover:opacity-100 text-red-500
            :disabled="isPending(fav.pokemonId)"
            @click="handleRemove(fav.pokemonId)"
          >
            Remove
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
