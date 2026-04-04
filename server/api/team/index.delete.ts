import { sql } from 'drizzle-orm'
import { teamMembers } from '../../database/schema'
import { db } from '../../utils/db'
import { buildTeamResponse } from '../../utils/teamResponse'
import { withSpan } from '../../utils/withSpan'

export default defineEventHandler(() => {
  return withSpan('team', 'team.clear', () => {
    const previousSize = withSpan('drizzle', 'db.team.count', () => {
      const row = db.select({ count: sql<number>`count(*)` }).from(teamMembers).get()
      return row?.count ?? 0
    }, { 'db.system': 'sqlite', 'db.statement': 'SELECT count(*) FROM team_members' }) as number

    withSpan('drizzle', 'db.team.deleteAll', () => {
      db.delete(teamMembers).run()
    }, { 'db.system': 'sqlite', 'db.statement': 'DELETE FROM team_members' })

    if (previousSize > 0) {
      getAppMetrics().teamMemberCount.add(-previousSize)
    }

    logInfo('Team cleared', { 'team.previous_size': previousSize })

    return buildTeamResponse()
  })
})
