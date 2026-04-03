import { SpanStatusCode, trace } from '@opentelemetry/api'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions'

export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig()
  const endpoint = config.otelEndpoint || 'http://localhost:4318'

  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: 'pokedex-server',
    }),
    spanProcessors: [
      // SimpleSpanProcessor for instant trace visibility in dev
      // Use BatchSpanProcessor in production for performance
      new SimpleSpanProcessor(
        new OTLPTraceExporter({
          url: `${endpoint}/v1/traces`,
        }),
      ),
    ],
  })

  provider.register()

  const tracer = trace.getTracer('nitro-server')

  // Auto-trace all API requests
  nitroApp.hooks.hook('request', (event) => {
    const path = getRequestURL(event).pathname
    if (path === '/api/__otel')
      return

    const method = getMethod(event)
    const span = tracer.startSpan(`${method} ${path}`, {
      attributes: {
        'http.method': method,
        'http.url': path,
      },
    })
    event.context._otelSpan = span
  })

  // End spans after response
  nitroApp.hooks.hook('afterResponse', (event) => {
    const span = event.context._otelSpan
    if (span) {
      span.setAttribute('http.status_code', getResponseStatus(event))
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()
    }
  })

  // End spans on error
  nitroApp.hooks.hook('error', (error, { event }) => {
    if (event) {
      const span = event.context._otelSpan
      if (span) {
        span.setStatus({
          code: SpanStatusCode.ERROR,
          message: error instanceof Error ? error.message.slice(0, 200) : 'Unknown error',
        })
        span.end()
      }
    }
  })

  // Graceful shutdown
  nitroApp.hooks.hook('close', async () => {
    await provider.shutdown()
  })
})
