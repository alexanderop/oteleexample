import { context, metrics, propagation, ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api'
import { logs, SeverityNumber } from '@opentelemetry/api-logs'
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto'
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-proto'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'
import { detectResources, envDetector, hostDetector, osDetector, processDetector, resourceFromAttributes } from '@opentelemetry/resources'
import { BatchLogRecordProcessor, LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs'
import { MeterProvider, PeriodicExportingMetricReader } from '@opentelemetry/sdk-metrics'
import { BatchSpanProcessor, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import {
  ATTR_CLIENT_ADDRESS,
  ATTR_ERROR_TYPE,
  ATTR_HTTP_REQUEST_METHOD,
  ATTR_HTTP_RESPONSE_STATUS_CODE,
  ATTR_HTTP_ROUTE,
  ATTR_NETWORK_PROTOCOL_VERSION,
  ATTR_SERVER_ADDRESS,
  ATTR_SERVICE_NAME,
  ATTR_URL_PATH,
  ATTR_URL_SCHEME,
  ATTR_USER_AGENT_ORIGINAL,
} from '@opentelemetry/semantic-conventions'
import { ATTR_DEPLOYMENT_ENVIRONMENT_NAME } from '@opentelemetry/semantic-conventions/incubating'

export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig()
  const endpoint = config.otelEndpoint || 'http://localhost:4318'

  const manualResource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: 'pokedex-server',
    'service.version': config.public.appVersion,
    [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: import.meta.dev ? 'development' : 'production',
    'telemetry.sdk.name': 'opentelemetry',
    'telemetry.sdk.language': 'nodejs',
  })

  // detectResources is synchronous in SDK 2.x — envDetector, hostDetector, osDetector, processDetector
  // add host.name, os.type, process.pid, process.runtime.version to every span.
  // Manual attrs win: detectedResource.merge(manualResource) gives manualResource priority.
  const detectedResource = detectResources({
    detectors: [envDetector, hostDetector, osDetector, processDetector],
  })
  const resource = detectedResource.merge(manualResource)

  const traceExporter = new OTLPTraceExporter({ url: `${endpoint}/v1/traces` })

  const provider = new NodeTracerProvider({
    resource,
    spanProcessors: [
      import.meta.dev
        ? new SimpleSpanProcessor(traceExporter)
        : new BatchSpanProcessor(traceExporter, {
            scheduledDelayMillis: 5000,
            maxExportBatchSize: 512,
            maxQueueSize: 2048,
          }),
    ],
  })

  provider.register()

  const loggerProvider = new LoggerProvider({
    resource,
    processors: [
      import.meta.dev
        ? new SimpleLogRecordProcessor(new OTLPLogExporter({ url: `${endpoint}/v1/logs` }))
        : new BatchLogRecordProcessor(new OTLPLogExporter({ url: `${endpoint}/v1/logs` }), {
            scheduledDelayMillis: 5000,
            maxExportBatchSize: 512,
            maxQueueSize: 2048,
            exportTimeoutMillis: 5000,
          }),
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
        exportIntervalMillis: 30000,
      }),
    ],
  })

  metrics.setGlobalMeterProvider(meterProvider)

  const meter = meterProvider.getMeter('nitro-server')

  const httpRequestCounter = meter.createCounter('http.server.request.count', {
    description: 'Total number of HTTP requests',
  })

  const httpRequestDuration = meter.createHistogram('http.server.request.duration', {
    description: 'HTTP request duration in seconds',
    unit: 's',
    advice: {
      // OTel HTTP semconv recommended buckets for seconds-unit duration histograms
      explicitBucketBoundaries: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    },
  })

  const httpActiveRequests = meter.createUpDownCounter('http.server.active_requests', {
    description: 'Number of active HTTP requests',
  })

  const tracer = trace.getTracer('nitro-server')

  // Patch the h3 router handler to wrap request handling in context.with()
  // This ensures context.active() returns the request span during handler execution,
  // so child spans from withSpan() and auto-instrumentations nest correctly.
  const routerIndex = nitroApp.h3App.stack.findIndex(
    layer => (layer.handler as any).__resolve__,
  )
  const routerLayer = nitroApp.h3App.stack[routerIndex]

  if (!routerLayer) {
    console.warn('[otel] Unable to find h3 router handler — span context wrapping disabled')
  }
  else {
    const originalHandler = routerLayer.handler
    nitroApp.h3App.stack.splice(routerIndex, 1, {
      ...routerLayer,
      handler: async (event) => {
        const url = getRequestURL(event)
        const path = url.pathname

        if (shouldIgnore(path))
          return await originalHandler(event)

        const method = getMethod(event)

        // Extract W3C trace context from incoming headers (traceparent/tracestate)
        // This links server spans as children of client-side fetch spans
        const incomingCtx = propagation.extract(ROOT_CONTEXT, getHeaders(event))

        const span = tracer.startSpan(`${method} ${path}`, {
          attributes: {
            [ATTR_HTTP_REQUEST_METHOD]: method,
            [ATTR_URL_PATH]: path,
            [ATTR_URL_SCHEME]: url.protocol.replace(':', ''),
            [ATTR_CLIENT_ADDRESS]: getRequestIP(event, { xForwardedFor: true }),
            [ATTR_SERVER_ADDRESS]: url.hostname,
            [ATTR_USER_AGENT_ORIGINAL]: getRequestHeader(event, 'User-Agent'),
            [ATTR_NETWORK_PROTOCOL_VERSION]: event.node.req.httpVersion,
          },
        }, incomingCtx)

        const ctx = trace.setSpan(incomingCtx, span)
        event.context.otel = { span, ctx, startTime: performance.now(), method, path }

        httpActiveRequests.add(1, { [ATTR_HTTP_REQUEST_METHOD]: method, [ATTR_HTTP_ROUTE]: path })

        // Run the handler inside context.with() so context.active() returns the request span
        return await context.with(ctx, () => originalHandler(event))
      },
    })
  }

  // Update span name with matched route pattern before response is sent
  nitroApp.hooks.hook('beforeResponse', (event) => {
    const otel = event.context.otel
    if (!otel)
      return

    const route = event.context.matchedRoute?.path ?? otel.path
    otel.span.updateName(`${otel.method} ${route}`)
    otel.span.setAttribute(ATTR_HTTP_ROUTE, route)
  })

  nitroApp.hooks.hook('afterResponse', (event) => {
    const otel = event.context.otel
    if (!otel)
      return

    const statusCode = getResponseStatus(event)
    const duration = (performance.now() - otel.startTime) / 1000

    otel.span.setAttribute(ATTR_HTTP_RESPONSE_STATUS_CODE, statusCode)

    if (statusCode >= 500) {
      otel.span.setStatus({ code: SpanStatusCode.ERROR })
    }
    else {
      otel.span.setStatus({ code: SpanStatusCode.OK })
    }

    if (otel.span.isRecording())
      otel.span.end()

    const metricAttrs = { [ATTR_HTTP_REQUEST_METHOD]: otel.method, [ATTR_HTTP_ROUTE]: otel.path, [ATTR_HTTP_RESPONSE_STATUS_CODE]: statusCode }

    httpRequestCounter.add(1, metricAttrs)
    httpRequestDuration.record(duration, metricAttrs)
    httpActiveRequests.add(-1, { [ATTR_HTTP_REQUEST_METHOD]: otel.method, [ATTR_HTTP_ROUTE]: otel.path })
  })

  nitroApp.hooks.hook('error', (error, { event }) => {
    if (!event)
      return

    const otel = event.context.otel
    if (!otel)
      return

    const errorMessage = error instanceof Error ? error.message.slice(0, 200) : 'Unknown error'

    otel.span.setStatus({ code: SpanStatusCode.ERROR, message: errorMessage })
    otel.span.setAttribute(ATTR_HTTP_RESPONSE_STATUS_CODE, 500)

    if (error instanceof Error) {
      otel.span.recordException(error)
      otel.span.setAttribute(ATTR_ERROR_TYPE, error.name)
      if (error.cause instanceof Error)
        otel.span.recordException(error.cause)
    }

    if (otel.span.isRecording())
      otel.span.end()

    httpRequestCounter.add(1, { [ATTR_HTTP_REQUEST_METHOD]: otel.method, [ATTR_HTTP_ROUTE]: otel.path, [ATTR_HTTP_RESPONSE_STATUS_CODE]: 500 })
    httpActiveRequests.add(-1, { [ATTR_HTTP_REQUEST_METHOD]: otel.method, [ATTR_HTTP_ROUTE]: otel.path })

    otelLogger.emit({
      context: otel.ctx,
      severityNumber: SeverityNumber.ERROR,
      severityText: 'ERROR',
      body: errorMessage,
      attributes: {
        [ATTR_HTTP_REQUEST_METHOD]: otel.method,
        [ATTR_URL_PATH]: otel.path,
        ...(error instanceof Error && { 'exception.type': error.name, 'exception.stacktrace': error.stack }),
      },
    })
  })

  nitroApp.hooks.hook('close', async () => {
    await Promise.all([provider.shutdown(), loggerProvider.shutdown(), meterProvider.shutdown()])
  })
})
