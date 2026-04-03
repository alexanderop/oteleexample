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
      <div grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 mb-6>
        <PokemonCard
          v-for="pokemon in data.results"
          :key="pokemon.id"
          :id="pokemon.id"
          :name="pokemon.name"
          :sprite-url="pokemon.spriteUrl"
        />
      </div>

      <!-- Inline pagination -->
      <div flex justify-center items-center gap-4>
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
