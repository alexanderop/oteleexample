<script setup lang="ts">
definePageMeta({
  layout: 'default',
})

useComponentTracing('PokemonDetail')

const route = useRoute()
const { data: pokemon, pending } = usePokemon(route.params.id as string)
const { addFavorite, removeFavorite, isPending } = useFavoriteToggle()
const { addPokemon: addToTeam, isPending: isTeamPending } = useTeamActions()
const { data: teamData } = useTeam()

const { data: favoritesData, refresh: refreshFavorites } = useFavorites()

const isFavorited = computed(() => {
  if (!pokemon.value || !favoritesData.value)
    return false
  return favoritesData.value.favorites.some(f => f.pokemonId === pokemon.value!.id)
})

const isOnTeam = computed(() => {
  if (!pokemon.value || !teamData.value)
    return false
  return teamData.value.members.some(m => m.pokemonId === pokemon.value!.id)
})

const teamFull = computed(() => (teamData.value?.members.length ?? 0) >= 6)

async function handleAddToTeam() {
  if (!pokemon.value)
    return
  await withSpan('team.addFromDetail', async (span) => {
    span.setAttribute('pokemon.id', pokemon.value!.id)
    span.setAttribute('pokemon.name', pokemon.value!.name)
    const result = await addToTeam(pokemon.value!.id)
    if (result)
      teamData.value = result
  })
}

async function toggleFavorite() {
  if (!pokemon.value)
    return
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
    <NuxtLink to="/pokemon" mb-4 opacity-75 inline-block hover:opacity-100>
      &larr; Back to list
    </NuxtLink>

    <div v-if="pending" text-lg opacity-50>
      <span animate-pulse>Loading...</span>
    </div>

    <template v-if="pokemon">
      <div mx-auto max-w-md>
        <img
          :src="pokemon.spriteUrl"
          :alt="pokemon.name"

          image-rendering-pixelated mx-auto h-48 w-48
        >

        <h1 text-3xl font-bold mb-2 capitalize>
          {{ pokemon.name }}
        </h1>
        <p text-sm mb-4 opacity-50>
          #{{ String(pokemon.id).padStart(3, '0') }}
        </p>

        <div mb-6 flex gap-2 justify-center>
          <button
            class="btn"
            :disabled="isPending(pokemon.id)"
            @click="toggleFavorite"
          >
            {{ isFavorited ? '♥ Unfavorite' : '♡ Favorite' }}
          </button>
          <button
            class="btn"
            :disabled="isOnTeam || teamFull || isTeamPending(pokemon.id)"
            @click="handleAddToTeam"
          >
            {{ isOnTeam ? '✓ On Team' : teamFull ? 'Team Full' : '+ Add to Team' }}
          </button>
        </div>

        <div mb-4>
          <h2 text-lg font-semibold mb-2>
            Types
          </h2>
          <div flex gap-2 justify-center>
            <span
              v-for="type in pokemon.types"
              :key="type"

              text-sm text-teal-800 px-3 py-1 rounded-full bg-teal-100 capitalize dark:text-teal-200 dark:bg-teal-900
            >
              {{ type }}
            </span>
          </div>
        </div>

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

        <div mb-4>
          <h2 text-lg font-semibold mb-2>
            Stats
          </h2>
          <div mx-auto text-left max-w-xs>
            <div v-for="stat in pokemon.stats" :key="stat.name" mb-1 flex gap-2 items-center>
              <span text-xs text-right opacity-75 w-28 capitalize>{{ stat.name }}</span>
              <div rounded-full bg-gray-200 flex-1 h-2 dark:bg-gray-700>
                <div
                  rounded-full bg-teal-500 h-2 transition-all
                  :style="{ width: `${Math.min(100, stat.value / 1.5)}%` }"
                />
              </div>
              <span text-xs w-8>{{ stat.value }}</span>
            </div>
          </div>
        </div>

        <div>
          <h2 text-lg font-semibold mb-2>
            Abilities
          </h2>
          <div flex flex-wrap gap-2 justify-center>
            <span
              v-for="ability in pokemon.abilities"
              :key="ability"

              text-sm px-3 py-1 rounded-lg bg-gray-100 capitalize dark:bg-gray-800
            >
              {{ ability }}
            </span>
          </div>
        </div>
      </div>
    </template>
  </div>
</template>
