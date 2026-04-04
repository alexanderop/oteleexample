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

    getAppMetrics().favoritesChanged.add(-1)

    logInfo(`Deleted favorite: ${pokemonId}`, { 'pokemon.id': pokemonId })

    setResponseStatus(event, 204)
    return null
  }, {
    'db.system': 'sqlite',
    'db.statement': 'DELETE FROM favorites WHERE pokemon_id = ?',
    'pokemon.id': pokemonId,
  })
})
