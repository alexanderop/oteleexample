import { buildTeamResponse } from '../../utils/teamResponse'
import { withSpan } from '../../utils/withSpan'

export default defineEventHandler(() => {
  return withSpan('team', 'team.get', () => {
    return buildTeamResponse()
  })
})
