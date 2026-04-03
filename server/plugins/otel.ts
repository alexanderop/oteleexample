import { propagation, ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api'
import { logs, SeverityNumber } from '@opentelemetry/api-logs'
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto'
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs'
import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics'
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions'

export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig()
  const endpoint = config.otelEndpoint || 'http://localhost:4318'

  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: 'pokedex-server',
  })

  const provider = new NodeTracerProvider({
    resource,
    spanProcessors: [
      new SimpleSpanProcessor(
        new OTLPTraceExporter({
          url: `${endpoint}/v1/traces`,
        }),
      ),
    ],
  })

  provider.register()

  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      new SimpleLogRecordProcessor(
        new OTLPLogExporter({
          url: `${endpoint}/v1/logs`,
        }),
      ),
    ],
  })

  logs.setGlobalLoggerProvider(loggerProvider)
  const otelLogger = loggerProvider.getLogger('nitro-server')

  const meterProvider = new MeterProvider({
    resource,
    readers: [
      new PeriodicExportingMetricReader({
        exporter: new OTLPMetricExporter({
          url: `${endpoint}/v1/metrics`,
        }),
        exportIntervalMillis: 5000,
      }),
    ],
  })

  const meter = meterProvider.getMeter('nitro-server')

  const httpRequestCounter = meter.createCounter('http.server.request.count', {
    description: 'Total number of HTTP requests',
  })

  const httpRequestDuration = meter.createHistogram('http.server.request.duration', {
    description: 'HTTP request duration in milliseconds',
    unit: 'ms',
  })

  const httpActiveRequests = meter.createUpDownCounter('http.server.active_requests', {
    description: 'Number of active HTTP requests',
  })

  const tracer = trace.getTracer('nitro-server')

  nitroApp.hooks.hook('request', (event) => {
    const path = getRequestURL(event).pathname
    if (path === '/api/__otel')
      return

    const method = getMethod(event)

    // Extract W3C trace context from incoming headers (traceparent/tracestate)
    // This links server spans as children of client-side fetch spans
    const incomingCtx = propagation.extract(ROOT_CONTEXT, getHeaders(event))

    const span = tracer.startSpan(`${method} ${path}`, {
      attributes: {
        'http.method': method,
        'http.url': path,
      },
    }, incomingCtx)
    // Store the span context so downstream withSpan calls can nest as children
    const ctx = trace.setSpan(incomingCtx, span)
    event.context._otelSpan = span
    event.context._otelCtx = ctx
    event.context._otelMethod = method
    event.context._otelPath = path
    event.context._otelStartTime = performance.now()

    httpActiveRequests.add(1, { 'http.method': method, 'http.route': path })

    otelLogger.emit({
      severityNumber: SeverityNumber.INFO,
      severityText: 'INFO',
      body: `${method} ${path}`,
      attributes: {
        'http.method': method,
        'http.url': path,
      },
    })
  })

  nitroApp.hooks.hook('afterResponse', (event) => {
    const span = event.context._otelSpan
    if (!span)
      return

    const method = event.context._otelMethod as string
    const path = event.context._otelPath as string
    const statusCode = getResponseStatus(event)
    const duration = performance.now() - (event.context._otelStartTime as number)

    span.setAttribute('http.status_code', statusCode)
    span.setStatus({ code: SpanStatusCode.OK })
    span.end()

    const metricAttrs = { 'http.method': method, 'http.route': path, 'http.status_code': statusCode }

    httpRequestCounter.add(1, metricAttrs)
    httpRequestDuration.record(duration, metricAttrs)
    httpActiveRequests.add(-1, { 'http.method': method, 'http.route': path })

    otelLogger.emit({
      severityNumber: SeverityNumber.INFO,
      severityText: 'INFO',
      body: `Response ${statusCode} for ${method} ${path}`,
      attributes: {
        'http.method': method,
        'http.url': path,
        'http.status_code': statusCode,
      },
    })
  })

  nitroApp.hooks.hook('error', (error, { event }) => {
    if (!event)
      return

    const span = event.context._otelSpan
    if (!span)
      return

    const method = event.context._otelMethod as string
    const path = event.context._otelPath as string
    const errorMessage = error instanceof Error ? error.message.slice(0, 200) : 'Unknown error'

    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: errorMessage,
    })
    span.end()

    httpRequestCounter.add(1, { 'http.method': method, 'http.route': path, 'http.status_code': 500 })
    httpActiveRequests.add(-1, { 'http.method': method, 'http.route': path })

    otelLogger.emit({
      severityNumber: SeverityNumber.ERROR,
      severityText: 'ERROR',
      body: errorMessage,
      attributes: {
        'http.method': method,
        'http.url': path,
        ...(error instanceof Error && { 'exception.type': error.name, 'exception.stacktrace': error.stack }),
      },
    })
  })

  nitroApp.hooks.hook('close', async () => {
    await Promise.all([provider.shutdown(), loggerProvider.shutdown(), meterProvider.shutdown()])
  })
})
