interface PokemonListItem {
  id: number
  name: string
  spriteUrl: string
}

interface PokemonListResponse {
  results: PokemonListItem[]
  count: number
  page: number
  totalPages: number
}

interface PokemonDetail {
  id: number
  name: string
  spriteUrl: string
  types: string[]
  height: number
  weight: number
  stats: { name: string, value: number }[]
  abilities: string[]
}

export function usePokemonList() {
  const page = ref(1)
  const data = ref<PokemonListResponse | null>(null)
  const pending = ref(false)
  const error = ref<Error | null>(null)
  let controller: AbortController | null = null

  async function fetchPage(newPage: number) {
    if (controller)
      controller.abort()
    controller = new AbortController()
    const { signal } = controller

    page.value = newPage
    pending.value = true
    error.value = null

    try {
      const result = await $fetch<PokemonListResponse>('/api/pokemon', {
        query: { page: newPage },
        signal,
      })
      if (!signal.aborted) {
        data.value = result
      }
    }
    catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError')
        return
      if (!signal.aborted) {
        error.value = e as Error
      }
    }
    finally {
      if (!signal.aborted) {
        pending.value = false
      }
    }
  }

  fetchPage(1)

  return { data, pending, error, page, fetchPage }
}

export function usePokemon(id: string | number) {
  return useFetch<PokemonDetail>(`/api/pokemon/${id}`)
}
