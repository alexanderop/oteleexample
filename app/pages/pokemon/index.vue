<script setup lang="ts">
definePageMeta({
  layout: 'default',
})

const { data, pending, page, fetchPage } = usePokemonList()
</script>

<template>
  <div>
    <h1 text-3xl font-bold mb-6>
      Pokemon
    </h1>

    <div v-if="pending && !data" text-lg opacity-50>
      <span animate-pulse>Loading Pokemon...</span>
    </div>

    <template v-if="data">
      <div mb-6 gap-4 grid grid-cols-2 md:grid-cols-4 sm:grid-cols-3>
        <PokemonCard
          v-for="pokemon in data.results"
          :id="pokemon.id"
          :key="pokemon.id"
          :name="pokemon.name"
          :sprite-url="pokemon.spriteUrl"
        />
      </div>

      <!-- Inline pagination -->
      <div flex gap-4 items-center justify-center>
        <button
          :disabled="page <= 1 || pending"
          class="btn"
          @click="fetchPage(page - 1)"
        >
          Previous
        </button>
        <span text-sm opacity-75>
          Page {{ data.page }} of {{ data.totalPages }}
        </span>
        <button
          :disabled="page >= data.totalPages || pending"
          class="btn"
          @click="fetchPage(page + 1)"
        >
          Next
        </button>
      </div>
    </template>
  </div>
</template>
