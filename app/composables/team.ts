import type { TypeCoverage } from '../../server/utils/typeChart'

interface TeamMember {
  id: number
  pokemonId: number
  name: string
  spriteUrl: string
  types: string[]
  slot: number
  createdAt: string
}

interface TeamResponse {
  members: TeamMember[]
  coverage: TypeCoverage
}

export function useTeam() {
  return useFetch<TeamResponse>('/api/team')
}

const pendingIds = ref(new Set<number>())
const clearing = ref(false)

export function useTeamActions() {
  function isPending(pokemonId: number) {
    return pendingIds.value.has(pokemonId)
  }

  async function addPokemon(pokemonId: number) {
    if (pendingIds.value.has(pokemonId))
      return
    pendingIds.value = new Set([...pendingIds.value, pokemonId])
    try {
      return await withSpan('team.addPokemon', async (span) => {
        span.setAttribute('pokemon.id', pokemonId)
        const result = await $fetch<TeamResponse>('/api/team', {
          method: 'POST',
          body: { pokemonId },
        })
        span.setAttribute('team.size', result.members.length)
        span.setAttribute('team.coverage_score', result.coverage.score)
        return result
      })
    }
    finally {
      const next = new Set(pendingIds.value)
      next.delete(pokemonId)
      pendingIds.value = next
    }
  }

  async function removePokemon(pokemonId: number) {
    if (pendingIds.value.has(pokemonId))
      return
    pendingIds.value = new Set([...pendingIds.value, pokemonId])
    try {
      return await withSpan('team.removePokemon', async (span) => {
        span.setAttribute('pokemon.id', pokemonId)
        const result = await $fetch<TeamResponse>(`/api/team/${pokemonId}`, {
          method: 'DELETE',
        })
        span.setAttribute('team.size', result.members.length)
        return result
      })
    }
    finally {
      const next = new Set(pendingIds.value)
      next.delete(pokemonId)
      pendingIds.value = next
    }
  }

  async function clearTeam() {
    if (clearing.value)
      return
    clearing.value = true
    try {
      return await withSpan('team.clearTeam', async (span) => {
        const result = await $fetch<TeamResponse>('/api/team', {
          method: 'DELETE',
        })
        span.setAttribute('team.size', 0)
        return result
      })
    }
    finally {
      clearing.value = false
    }
  }

  return { addPokemon, removePokemon, clearTeam, isPending, clearing }
}
