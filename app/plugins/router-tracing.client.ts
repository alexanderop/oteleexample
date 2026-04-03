import type { Span } from '@opentelemetry/api'
import { SpanStatusCode, trace } from '@opentelemetry/api'

export default defineNuxtPlugin(() => {
  const router = useRouter()
  const tracer = trace.getTracer('pokedex-router')

  router.beforeEach((to, from) => {
    const span = tracer.startSpan('navigation', {
      attributes: {
        'route.from': from.fullPath,
        'route.to': to.fullPath,
        'route.name': String(to.name ?? ''),
      },
    })
    to.meta._otelSpan = span
  })

  router.afterEach((to, _from, failure) => {
    const span = to.meta._otelSpan as Span | undefined
    if (!span)
      return

    if (failure) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: failure.message })
    }
    else {
      span.setStatus({ code: SpanStatusCode.OK })
    }
    span.end()
    delete to.meta._otelSpan
  })
})
