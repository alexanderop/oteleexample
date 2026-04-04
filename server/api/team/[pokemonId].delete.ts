import { eq } from 'drizzle-orm'
import { teamMembers } from '../../database/schema'
import { db } from '../../utils/db'
import { buildTeamResponse } from '../../utils/teamResponse'
import { withSpan } from '../../utils/withSpan'

export default defineEventHandler((event) => {
  const pokemonId = Number(getRouterParam(event, 'pokemonId'))

  if (!Number.isInteger(pokemonId) || pokemonId < 1) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
  }

  return withSpan('team', 'team.remove', () => {
    const deleted = withSpan('drizzle', 'db.team.delete', () => {
      return db.delete(teamMembers).where(eq(teamMembers.pokemonId, pokemonId)).run()
    }, {
      'db.system': 'sqlite',
      'db.statement': 'DELETE FROM team_members WHERE pokemon_id = ?',
      'pokemon.id': pokemonId,
    }) as { changes: number }

    if (deleted.changes > 0) {
      getAppMetrics().teamMemberCount.add(-1)
      logInfo(`Team member removed: ${pokemonId}`, { 'pokemon.id': pokemonId })
    }

    return buildTeamResponse()
  }, { 'pokemon.id': pokemonId })
})
