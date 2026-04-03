import { z } from 'zod/v4'
import { eq } from 'drizzle-orm'
import { db } from '~/server/utils/db'
import { favorites } from '~/server/database/schema'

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

  const existing = db
    .select()
    .from(favorites)
    .where(eq(favorites.pokemonId, parsed.data.pokemonId))
    .get()

  if (existing) {
    throw createError({ statusCode: 409, statusMessage: 'Already favorited' })
  }

  const result = db.insert(favorites).values({
    pokemonId: parsed.data.pokemonId,
    name: parsed.data.name,
    spriteUrl: parsed.data.spriteUrl,
  }).returning().get()

  return { favorite: result }
})
