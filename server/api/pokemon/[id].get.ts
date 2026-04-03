import { SpanStatusCode, trace } from '@opentelemetry/api'

const NUMERIC_RE = /^\d+$/
const ALPHA_RE = /^[a-z-]+$/

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id')

  if (!id || (!NUMERIC_RE.test(id) && !ALPHA_RE.test(id))) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
  }

  const tracer = trace.getTracer('pokeapi')

  return tracer.startActiveSpan('pokeapi.detail', async (span) => {
    span.setAttribute('pokemon.id', id)
    try {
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

      span.setAttribute('pokemon.name', pokemon.name)
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()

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
    }
    catch (e: unknown) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(e) })
      span.end()
      throw e
    }
  })
})
