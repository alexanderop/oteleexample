interface Favorite {
  id: number
  pokemonId: number
  name: string
  spriteUrl: string
  createdAt: string
}

export function useFavorites() {
  return useFetch<{ favorites: Favorite[] }>('/api/favorites')
}

const pendingIds = ref(new Set<number>())

async function withPending(pokemonId: number, fn: () => Promise<void>) {
  if (pendingIds.value.has(pokemonId))
    return
  pendingIds.value = new Set([...pendingIds.value, pokemonId])
  try {
    await fn()
  }
  finally {
    const next = new Set(pendingIds.value)
    next.delete(pokemonId)
    pendingIds.value = next
  }
}

export function useFavoriteToggle() {
  function isPending(pokemonId: number) {
    return pendingIds.value.has(pokemonId)
  }

  async function addFavorite(pokemon: { id: number, name: string, spriteUrl: string }) {
    await withPending(pokemon.id, () =>
      $fetch('/api/favorites', {
        method: 'POST',
        body: {
          pokemonId: pokemon.id,
          name: pokemon.name,
          spriteUrl: pokemon.spriteUrl,
        },
      }))
  }

  async function removeFavorite(pokemonId: number) {
    await withPending(pokemonId, () =>
      $fetch(`/api/favorites/${pokemonId}`, { method: 'DELETE' }))
  }

  return { addFavorite, removeFavorite, isPending }
}
