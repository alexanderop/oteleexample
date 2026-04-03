import { SpanStatusCode, trace } from '@opentelemetry/api'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = 20
  const offset = (page - 1) * limit

  const tracer = trace.getTracer('pokeapi')

  return tracer.startActiveSpan('pokeapi.list', async (span) => {
    span.setAttribute('pokemon.page', page)
    span.setAttribute('pokemon.limit', limit)
    try {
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

      span.setAttribute('pokemon.count', response.count)
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()

      return {
        results,
        count: response.count,
        page,
        totalPages: Math.ceil(response.count / limit),
      }
    }
    catch (e: unknown) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(e) })
      span.end()
      throw e
    }
  })
})
