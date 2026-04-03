import { eq } from 'drizzle-orm'
import { favorites } from '../../database/schema'
import { db } from '../../utils/db'
import { withSpan } from '../../utils/withSpan'

export default defineEventHandler((event) => {
  const pokemonId = Number(getRouterParam(event, 'pokemonId'))

  if (!Number.isInteger(pokemonId) || pokemonId < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
  }

  return withSpan('drizzle', 'db.favorites.delete', () => {
    db.delete(favorites).where(eq(favorites.pokemonId, pokemonId)).run()
    setResponseStatus(event, 204)
    return null
  }, { 'db.system': 'sqlite', 'pokemon.id': pokemonId }, event.context._otelCtx)
})
