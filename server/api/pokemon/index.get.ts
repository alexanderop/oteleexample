import { withSpan } from '../../utils/withSpan'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = 20
  const offset = (page - 1) * limit

  return withSpan('pokeapi', 'pokeapi.list', async () => {
    const response = await $fetch<{
      count: number
      results: { name: string, url: string }[]
    }>(`https://pokeapi.co/api/v2/pokemon?offset=${offset}&limit=${limit}`)

    const results = response.results.map((p) => {
      const id = Number(p.url.split('/').filter(Boolean).pop())
      return {
        id,
        name: p.name,
        spriteUrl: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`,
      }
    })

    return {
      results,
      count: response.count,
      page,
      totalPages: Math.ceil(response.count / limit),
    }
  }, { 'pokemon.page': page, 'pokemon.limit': limit }, event.context._otelCtx)
})
