import { SpanStatusCode, trace } from '@opentelemetry/api'
import { eq } from 'drizzle-orm'
import { z } from 'zod/v4'
import { favorites } from '../../database/schema'
import { db } from '../../utils/db'

const favoriteSchema = z.object({
  pokemonId: z.number().int().min(1).max(100000),
  name: z.string().min(1).max(50).regex(/^[a-z0-9-]+$/),
  spriteUrl: z.string().url().startsWith('https://'),
})

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const parsed = favoriteSchema.safeParse(body)

  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid request body' })
  }

  const tracer = trace.getTracer('drizzle')

  return tracer.startActiveSpan('db.favorites.insert', (span) => {
    span.setAttribute('db.system', 'sqlite')
    span.setAttribute('pokemon.id', parsed.data.pokemonId)
    span.setAttribute('pokemon.name', parsed.data.name)

    let spanEnded = false
    try {
      const existing = db
        .select()
        .from(favorites)
        .where(eq(favorites.pokemonId, parsed.data.pokemonId))
        .get()

      if (existing) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: 'Already favorited' })
        span.end()
        spanEnded = true
        throw createError({ statusCode: 409, statusMessage: 'Already favorited' })
      }

      const result = db.insert(favorites).values({
        pokemonId: parsed.data.pokemonId,
        name: parsed.data.name,
        spriteUrl: parsed.data.spriteUrl,
      }).returning().get()

      span.setStatus({ code: SpanStatusCode.OK })
      span.end()
      spanEnded = true
      return { favorite: result }
    }
    catch (e: unknown) {
      if (!spanEnded) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: String(e) })
        span.end()
      }
      throw e
    }
  })
})
