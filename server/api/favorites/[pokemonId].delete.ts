import { eq } from 'drizzle-orm'
import { db } from '~/server/utils/db'
import { favorites } from '~/server/database/schema'

export default defineEventHandler((event) => {
  const pokemonId = Number(getRouterParam(event, 'pokemonId'))

  if (!Number.isInteger(pokemonId) || pokemonId < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
  }

  db.delete(favorites).where(eq(favorites.pokemonId, pokemonId)).run()

  setResponseStatus(event, 204)
  return null
})
