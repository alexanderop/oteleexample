import { SpanStatusCode, trace } from '@opentelemetry/api'
import { eq } from 'drizzle-orm'
import { db } from '~/server/utils/db'
import { favorites } from '~/server/database/schema'

export default defineEventHandler((event) => {
  const pokemonId = Number(getRouterParam(event, 'pokemonId'))

  if (!Number.isInteger(pokemonId) || pokemonId < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
  }

  const tracer = trace.getTracer('drizzle')

  return tracer.startActiveSpan('db.favorites.delete', (span) => {
    span.setAttribute('db.system', 'sqlite')
    span.setAttribute('pokemon.id', pokemonId)
    try {
      db.delete(favorites).where(eq(favorites.pokemonId, pokemonId)).run()
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()

      setResponseStatus(event, 204)
      return null
    }
    catch (e: unknown) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(e) })
      span.end()
      throw e
    }
  })
})
