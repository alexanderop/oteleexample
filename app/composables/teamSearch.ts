interface TeamSearchResult {
  id: number
  name: string
  spriteUrl: string
}

interface TeamSearchDetail {
  id: number
  name: string
  spriteUrl: string
}

export function normalizeTeamSearchQuery(query: string) {
  return query.trim().toLowerCase()
}

function isNotFoundError(error: unknown) {
  if (!error || typeof error !== 'object')
    return false

  const statusCode = 'statusCode' in error ? Number(error.statusCode) : Number.NaN
  const status = 'status' in error ? Number(error.status) : Number.NaN
  return statusCode === 404 || status === 404
}

export async function searchTeamPokemon(query: string): Promise<TeamSearchResult[]> {
  const normalizedQuery = normalizeTeamSearchQuery(query)

  if (!normalizedQuery)
    return []

  try {
    const pokemon = await $fetch<TeamSearchDetail>(`/api/pokemon/${normalizedQuery}`)

    return [{
      id: pokemon.id,
      name: pokemon.name,
      spriteUrl: pokemon.spriteUrl,
    }]
  }
  catch (error) {
    if (isNotFoundError(error))
      return []
    throw error
  }
}