import { withSpan } from '../../utils/withSpan'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = 20
  const offset = (page - 1) * limit

  return withSpan('pokeapi', 'pokeapi.list', async () => {
    const start = performance.now()
    const response = await $fetch<{
      count: number
      results: { name: string, url: string }[]
    }>(`https://pokeapi.co/api/v2/pokemon?offset=${offset}&limit=${limit}`)
    const duration = (performance.now() - start) / 1000

    const { pokeapiCallCount, pokeapiDuration } = getAppMetrics()
    pokeapiCallCount.add(1, { 'pokeapi.endpoint': 'list' })
    pokeapiDuration.record(duration, { 'pokeapi.endpoint': 'list' })

    const results = response.results.map((p) => {
      const id = Number(p.url.split('/').filter(Boolean).pop())
      return {
        id,
        name: p.name,
        spriteUrl: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`,
      }
    })

    logInfo(`Fetched ${results.length} pokemon from PokeAPI (page ${page})`, { 'pokemon.page': page, 'pokemon.count': results.length })

    return {
      results,
      count: response.count,
      page,
      totalPages: Math.ceil(response.count / limit),
    }
  }, { 'pokemon.page': page, 'pokemon.limit': limit })
})
