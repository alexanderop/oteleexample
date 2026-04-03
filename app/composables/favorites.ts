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

export function useFavoriteToggle() {
  function isPending(pokemonId: number) {
    return pendingIds.value.has(pokemonId)
  }

  async function addFavorite(pokemon: { id: number, name: string, spriteUrl: string }) {
    if (pendingIds.value.has(pokemon.id))
      return
    pendingIds.value = new Set([...pendingIds.value, pokemon.id])

    try {
      await $fetch('/api/favorites', {
        method: 'POST',
        body: {
          pokemonId: pokemon.id,
          name: pokemon.name,
          spriteUrl: pokemon.spriteUrl,
        },
      })
    }
    finally {
      const next = new Set(pendingIds.value)
      next.delete(pokemon.id)
      pendingIds.value = next
    }
  }

  async function removeFavorite(pokemonId: number) {
    if (pendingIds.value.has(pokemonId))
      return
    pendingIds.value = new Set([...pendingIds.value, pokemonId])

    try {
      await $fetch(`/api/favorites/${pokemonId}`, { method: 'DELETE' })
    }
    finally {
      const next = new Set(pendingIds.value)
      next.delete(pokemonId)
      pendingIds.value = next
    }
  }

  return { addFavorite, removeFavorite, isPending }
}
