<script setup lang="ts">
definePageMeta({
  layout: 'default',
})

useComponentTracing('TeamBuilder')

const { data } = useTeam()
const { addPokemon, removePokemon, clearTeam, isPending, clearing } = useTeamActions()

const searchQuery = ref('')
const searchResults = ref<{ id: number, name: string, spriteUrl: string }[]>([])
const searchMessage = ref('')
const searching = ref(false)

const MAX_TEAM_SIZE = 6

const emptySlots = computed(() => {
  const filled = data.value?.members.length ?? 0
  return Math.max(0, MAX_TEAM_SIZE - filled)
})

async function search() {
  const query = normalizeTeamSearchQuery(searchQuery.value)

  searchResults.value = []
  searchMessage.value = ''

  if (!query)
    return

  searching.value = true

  try {
    searchResults.value = await searchTeamPokemon(query)

    if (!searchResults.value.length)
      searchMessage.value = `No Pokemon found for \"${query}\".`
  }
  catch {
    searchMessage.value = 'Search failed. Please try again.'
  }
  finally {
    searching.value = false
  }
}

async function handleAdd(pokemonId: number) {
  const result = await addPokemon(pokemonId)
  if (result)
    data.value = result
  searchQuery.value = ''
  searchResults.value = []
  searchMessage.value = ''
}

async function handleRemove(pokemonId: number) {
  const result = await removePokemon(pokemonId)
  if (result)
    data.value = result
}

async function handleClear() {
  const result = await clearTeam()
  if (result)
    data.value = result
}

const typeColors: Record<string, string> = {
  normal: 'bg-gray-400',
  fire: 'bg-red-500',
  water: 'bg-blue-500',
  electric: 'bg-yellow-400',
  grass: 'bg-green-500',
  ice: 'bg-cyan-300',
  fighting: 'bg-red-700',
  poison: 'bg-purple-500',
  ground: 'bg-amber-600',
  flying: 'bg-indigo-300',
  psychic: 'bg-pink-500',
  bug: 'bg-lime-500',
  rock: 'bg-amber-700',
  ghost: 'bg-purple-700',
  dragon: 'bg-violet-700',
  dark: 'bg-gray-700',
  steel: 'bg-gray-400',
  fairy: 'bg-pink-300',
}
</script>

<template>
  <div>
    <h1 text-3xl font-bold mb-6>
      Team Builder
    </h1>

    <!-- Search to add Pokemon -->
    <div v-if="(data?.members.length ?? 0) < MAX_TEAM_SIZE" mx-auto mb-8 max-w-md>
      <div flex gap-2>
        <input
          v-model="searchQuery"
          placeholder="Search Pokemon to add..."
          border="~ gray-300 dark:gray-600"
          px-4 py-2 outline-none rounded-lg bg-transparent flex-1 focus:border-teal-500
          @keydown.enter="search"
        >
        <button class="btn" :disabled="searching" @click="search">
          Search
        </button>
      </div>

      <div v-if="searchResults.length" mt-4 gap-2 grid grid-cols-2 sm:grid-cols-3>
        <button
          v-for="p in searchResults"
          :key="p.id"
          border="~ gray-200 dark:gray-700"
          p-2 text-left rounded-lg flex gap-2 transition-all items-center hover:border-teal-500
          :disabled="isPending(p.id)"
          @click="handleAdd(p.id)"
        >
          <img :src="p.spriteUrl" :alt="p.name" image-rendering-pixelated h-10 w-10>
          <div>
            <p text-sm font-semibold capitalize>
              {{ p.name }}
            </p>
            <p text-xs opacity-50>
              #{{ String(p.id).padStart(3, '0') }}
            </p>
          </div>
        </button>
      </div>

      <p v-else-if="searchMessage" mt-4 text-sm text-center opacity-70>
        {{ searchMessage }}
      </p>
    </div>

    <!-- Team Grid (6 slots) -->
    <div mb-8 gap-4 grid grid-cols-2 md:grid-cols-3 sm:grid-cols-3>
      <div
        v-for="member in data?.members"
        :key="member.pokemonId"
        border="~ gray-200 dark:gray-700"
        p-4 text-center rounded-lg relative
      >
        <img :src="member.spriteUrl" :alt="member.name" image-rendering-pixelated mx-auto h-24 w-24>
        <p font-semibold mt-1 capitalize>
          {{ member.name }}
        </p>
        <p text-xs opacity-50>
          Slot {{ member.slot }}
        </p>
        <div mt-1 flex gap-1 justify-center>
          <span
            v-for="type in member.types"
            :key="type"
            text-xs text-white px-2 py-0.5 rounded-full capitalize
            :class="typeColors[type] || 'bg-gray-500'"
          >
            {{ type }}
          </span>
        </div>
        <button
          text-sm text-red-500 mt-2 opacity-75 hover:opacity-100
          :disabled="isPending(member.pokemonId)"
          @click="handleRemove(member.pokemonId)"
        >
          Remove
        </button>
      </div>

      <!-- Empty slots -->
      <div
        v-for="i in emptySlots"
        :key="`empty-${i}`"
        border="~ dashed gray-300 dark:gray-600"
        p-4 rounded-lg opacity-40 flex flex-col items-center justify-center
      >
        <div text-4xl mb-2>
          ?
        </div>
        <p text-sm>
          Empty Slot
        </p>
      </div>
    </div>

    <!-- Clear Team button -->
    <div v-if="data?.members?.length" mb-8>
      <button
        text-sm text-red-500 opacity-75 hover:opacity-100
        :disabled="clearing"
        @click="handleClear"
      >
        Clear Team
      </button>
    </div>

    <!-- Type Coverage Analysis -->
    <div v-if="data?.coverage && data.members.length > 0" mx-auto text-left max-w-lg>
      <h2 text-xl font-bold mb-4 text-center>
        Type Coverage
      </h2>

      <!-- Score -->
      <div mb-4 text-center>
        <span text-3xl font-bold>{{ Math.round(data.coverage.score * 100) }}%</span>
        <p text-sm opacity-60>
          Offensive Coverage
        </p>
      </div>

      <!-- Coverage Bar -->
      <div mb-4>
        <div rounded-full bg-gray-200 h-3 dark:bg-gray-700>
          <div
            rounded-full bg-teal-500 h-3 transition-all
            :style="{ width: `${data.coverage.score * 100}%` }"
          />
        </div>
      </div>

      <!-- Super Effective Against -->
      <div mb-4>
        <h3 text-sm font-semibold mb-2 opacity-75>
          Super Effective Against
        </h3>
        <div flex flex-wrap gap-1>
          <span
            v-for="t in data.coverage.offensive.superEffective"
            :key="t"
            text-xs text-white px-2 py-0.5 rounded-full capitalize
            :class="typeColors[t] || 'bg-gray-500'"
          >
            {{ t }}
          </span>
        </div>
      </div>

      <!-- Weaknesses -->
      <div v-if="data.coverage.weaknesses.length" mb-4>
        <h3 text-sm font-semibold mb-2 opacity-75>
          Team Weaknesses
        </h3>
        <div flex flex-wrap gap-1>
          <span
            v-for="t in data.coverage.weaknesses"
            :key="t"
            border="~ red-300 dark:red-700"
            text-xs text-red-600 px-2 py-0.5 rounded-full capitalize dark:text-red-400
          >
            {{ t }}
          </span>
        </div>
      </div>

      <!-- Recommendations -->
      <div v-if="data.coverage.recommendations.length" mb-4>
        <h3 text-sm font-semibold mb-2 opacity-75>
          Recommended Types to Add
        </h3>
        <div flex flex-wrap gap-1>
          <span
            v-for="t in data.coverage.recommendations"
            :key="t"
            text-xs text-white px-2 py-0.5 rounded-full capitalize
            :class="typeColors[t] || 'bg-gray-500'"
          >
            {{ t }}
          </span>
        </div>
      </div>
    </div>

    <!-- Empty state -->
    <div v-if="!data?.members?.length" text-lg opacity-50>
      <p mb-2>
        No team members yet!
      </p>
      <p text-sm>
        Search for Pokemon above to start building your team.
      </p>
    </div>
  </div>
</template>
