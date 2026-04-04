import { withSpan } from '../../utils/withSpan'

const NUMERIC_RE = /^\d+$/
const ALPHA_RE = /^[a-z-]+$/

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')

  if (!id || (!NUMERIC_RE.test(id) && !ALPHA_RE.test(id))) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
  }

  return withSpan('pokeapi', 'pokeapi.detail', async () => {
    const start = performance.now()
    const pokemon = await $fetch<{
      id: number
      name: string
      height: number
      weight: number
      types: { type: { name: string } }[]
      stats: { base_stat: number, stat: { name: string } }[]
      abilities: { ability: { name: string } }[]
      sprites: { front_default: string }
    }>(`https://pokeapi.co/api/v2/pokemon/${id}`)
    const duration = (performance.now() - start) / 1000

    const { pokeapiCallCount, pokeapiDuration } = getAppMetrics()
    pokeapiCallCount.add(1, { 'pokeapi.endpoint': 'detail' })
    pokeapiDuration.record(duration, { 'pokeapi.endpoint': 'detail' })

    logInfo(`Fetched pokemon detail: ${pokemon.name}`, { 'pokemon.id': pokemon.id, 'pokemon.name': pokemon.name })

    return {
      id: pokemon.id,
      name: pokemon.name,
      spriteUrl: pokemon.sprites.front_default,
      types: pokemon.types.map(t => t.type.name),
      height: pokemon.height,
      weight: pokemon.weight,
      stats: pokemon.stats.map(s => ({
        name: s.stat.name,
        value: s.base_stat,
      })),
      abilities: pokemon.abilities.map(a => a.ability.name),
    }
  }, { 'pokemon.id': id })
})
