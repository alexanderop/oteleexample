import { SpanStatusCode, trace } from '@opentelemetry/api'
import { db } from '~/server/utils/db'
import { favorites } from '~/server/database/schema'

export default defineEventHandler(() => {
  const tracer = trace.getTracer('drizzle')

  return tracer.startActiveSpan('db.favorites.list', (span) => {
    span.setAttribute('db.system', 'sqlite')
    try {
      const results = db.select().from(favorites).all()
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()
      return { favorites: results }
    }
    catch (e: unknown) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(e) })
      span.end()
      throw e
    }
  })
})
