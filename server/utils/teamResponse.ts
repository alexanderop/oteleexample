import type { InferSelectModel } from 'drizzle-orm'
import { trace } from '@opentelemetry/api'
import { teamMembers } from '../database/schema'
import { db } from './db'
import { computeTypeCoverage } from './typeChart'
import { withSpan } from './withSpan'

export type TeamMember = InferSelectModel<typeof teamMembers>

export const MAX_TEAM_SIZE = 6

export function buildTeamResponse() {
  return withSpan('team', 'team.buildResponse', () => {
    const members = db.select().from(teamMembers).all() as TeamMember[]
    const allTypes = members.flatMap(m => m.types as string[])

    const coverage = withSpan('team', 'team.typeCoverage', () => {
      const result = computeTypeCoverage(allTypes)
      const span = trace.getActiveSpan()

      span?.setAttribute('team.size', members.length)
      span?.setAttribute('team.types_covered', result.offensive.superEffective.length)
      span?.setAttribute('team.coverage_score', result.score)
      span?.setAttribute('team.weaknesses', result.weaknesses.join(','))

      if (result.score < 0.5) {
        span?.addEvent('coverage.warning', {
          message: `Low type coverage: ${result.score}. Gaps: ${result.uncoveredTypes.join(', ')}`,
        })
      }

      getAppMetrics().teamCoverageScore.record(result.score)

      logInfo('Type coverage computed', {
        'team.size': members.length,
        'team.coverage_score': result.score,
        'team.weakness_count': result.weaknesses.length,
        'team.uncovered_count': result.uncoveredTypes.length,
      })

      return result
    }, { 'team.size': members.length })

    return { members, coverage }
  })
}
