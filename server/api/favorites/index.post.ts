import { eq } from 'drizzle-orm'
import { z } from 'zod/v4'
import { favorites } from '../../database/schema'
import { db } from '../../utils/db'
import { withSpan } from '../../utils/withSpan'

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

  return withSpan('drizzle', 'db.favorites.insert', () => {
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

    getAppMetrics().favoritesChanged.add(1)

    logInfo(`Created favorite: ${parsed.data.name}`, { 'pokemon.id': parsed.data.pokemonId, 'pokemon.name': parsed.data.name })

    return { favorite: result }
  }, {
    'db.system': 'sqlite',
    'db.statement': 'INSERT INTO favorites (pokemon_id, name, sprite_url) VALUES (?, ?, ?)',
    'pokemon.id': parsed.data.pokemonId,
    'pokemon.name': parsed.data.name,
  })
})
