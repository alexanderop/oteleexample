<script setup lang="ts">
definePageMeta({
  layout: 'default',
})

const route = useRoute()
const { data: pokemon, pending } = usePokemon(route.params.id as string)
const { addFavorite, removeFavorite, isPending } = useFavoriteToggle()
const { withSpan } = useTracing('pokemon-detail')

const { data: favoritesData, refresh: refreshFavorites } = useFavorites()

const isFavorited = computed(() => {
  if (!pokemon.value || !favoritesData.value) return false
  return favoritesData.value.favorites.some(f => f.pokemonId === pokemon.value!.id)
})

async function toggleFavorite() {
  if (!pokemon.value) return
  const p = pokemon.value

  await withSpan('toggle-favorite', async (span) => {
    span.setAttribute('pokemon.id', p.id)
    span.setAttribute('pokemon.name', p.name)
    span.setAttribute('action', isFavorited.value ? 'unfavorite' : 'favorite')

    if (isFavorited.value) {
      await removeFavorite(p.id)
    }
    else {
      await addFavorite({ id: p.id, name: p.name, spriteUrl: p.spriteUrl })
    }
    await refreshFavorites()
  })
}
</script>

<template>
  <div>
    <NuxtLink to="/pokemon" mb-4 inline-block opacity-75 hover:opacity-100>
      &larr; Back to list
    </NuxtLink>

    <div v-if="pending" text-lg opacity-50>
      <span animate-pulse>Loading...</span>
    </div>

    <template v-if="pokemon">
      <div max-w-md mx-auto>
        <img
          :src="pokemon.spriteUrl"
          :alt="pokemon.name"
          w-48 h-48 mx-auto
          image-rendering-pixelated
        >

        <h1 text-3xl font-bold capitalize mb-2>
          {{ pokemon.name }}
        </h1>
        <p text-sm opacity-50 mb-4>
          #{{ String(pokemon.id).padStart(3, '0') }}
        </p>

        <!-- Inline favorite button -->
        <button
          class="btn mb-6"
          :disabled="isPending(pokemon.id)"
          @click="toggleFavorite"
        >
          {{ isFavorited ? '♥ Unfavorite' : '♡ Favorite' }}
        </button>

        <!-- Types -->
        <div mb-4>
          <h2 text-lg font-semibold mb-2>
            Types
          </h2>
          <div flex gap-2 justify-center>
            <span
              v-for="type in pokemon.types"
              :key="type"
              px-3 py-1 rounded-full text-sm capitalize
              bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200
            >
              {{ type }}
            </span>
          </div>
        </div>

        <!-- Physical -->
        <div mb-4 flex gap-8 justify-center>
          <div>
            <p text-sm opacity-50>
              Height
            </p>
            <p font-semibold>
              {{ (pokemon.height / 10).toFixed(1) }}m
            </p>
          </div>
          <div>
            <p text-sm opacity-50>
              Weight
            </p>
            <p font-semibold>
              {{ (pokemon.weight / 10).toFixed(1) }}kg
            </p>
          </div>
        </div>

        <!-- Stats -->
        <div mb-4>
          <h2 text-lg font-semibold mb-2>
            Stats
          </h2>
          <div max-w-xs mx-auto text-left>
            <div v-for="stat in pokemon.stats" :key="stat.name" flex items-center gap-2 mb-1>
              <span text-xs w-28 text-right capitalize opacity-75>{{ stat.name }}</span>
              <div flex-1 bg-gray-200 dark:bg-gray-700 rounded-full h-2>
                <div
                  bg-teal-500 h-2 rounded-full transition-all
                  :style="{ width: `${Math.min(100, stat.value / 1.5)}%` }"
                />
              </div>
              <span text-xs w-8>{{ stat.value }}</span>
            </div>
          </div>
        </div>

        <!-- Abilities -->
        <div>
          <h2 text-lg font-semibold mb-2>
            Abilities
          </h2>
          <div flex gap-2 justify-center flex-wrap>
            <span
              v-for="ability in pokemon.abilities"
              :key="ability"
              text-sm px-3 py-1 rounded-lg capitalize
              bg-gray-100 dark:bg-gray-800
            >
              {{ ability }}
            </span>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
