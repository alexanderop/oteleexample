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
      <div gap-4 grid grid-cols-2 md:grid-cols-4 sm:grid-cols-3>
        <div v-for="fav in data!.favorites" :key="fav.pokemonId">
          <PokemonCard
            :id="fav.pokemonId"
            :name="fav.name"
            :sprite-url="fav.spriteUrl"
          />
          <button
            text-sm text-red-500 mt-1 opacity-75 hover:opacity-100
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
