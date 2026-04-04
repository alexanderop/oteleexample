// Use -otlp-proto (protobuf) instead of -otlp-http (JSON) — Aspire only accepts protobuf
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'
import { registerInstrumentations } from '@opentelemetry/instrumentation'
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load'
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch'
import { UserInteractionInstrumentation } from '@opentelemetry/instrumentation-user-interaction'
import { browserDetector } from '@opentelemetry/opentelemetry-browser-detector'
import { detectResources, resourceFromAttributes } from '@opentelemetry/resources'
import { BatchSpanProcessor, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { StackContextManager, WebTracerProvider } from '@opentelemetry/sdk-trace-web'
import { ATTR_DEPLOYMENT_ENVIRONMENT_NAME } from '@opentelemetry/semantic-conventions/incubating'

const OTEL_PROXY_RE = /\/api\/__otel/
// Only propagate traceparent to same-origin API routes (not external CDNs/analytics)
const SAME_ORIGIN_RE = /^\/api\//

export default defineNuxtPlugin({
  name: 'otel',
  enforce: 'pre', // Run before all other plugins so OTel is ready before components mount
  setup() {
    const config = useRuntimeConfig()
    if (!config.public.otelEnabled)
      return

    const exporter = new OTLPTraceExporter({
      url: '/api/__otel', // Proxy through Nitro to avoid CORS
    })

    // browserDetector adds browser.language, browser.mobile, browser.platform, browser.brands
    // Manual attrs win: detectedResource.merge(manualResource) gives manualResource priority.
    const resource = detectResources({ detectors: [browserDetector] }).merge(
      resourceFromAttributes({
        'service.name': 'pokedex-client',
        'service.version': config.public.appVersion,
        [ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: import.meta.dev ? 'development' : 'production',
        'telemetry.sdk.name': 'opentelemetry',
        'telemetry.sdk.language': 'webjs',
      }),
    )

    const provider = new WebTracerProvider({
      resource,
      spanProcessors: [
        // SimpleSpanProcessor for instant visibility in dev; BatchSpanProcessor in production
        import.meta.dev
          ? new SimpleSpanProcessor(exporter)
          : new BatchSpanProcessor(exporter, {
              scheduledDelayMillis: 2000,
              maxExportBatchSize: 64,
              maxQueueSize: 256,
              exportTimeoutMillis: 5000,
            }),
      ],
    })

    // StackContextManager: no Zone.js dependency, no Vue reactivity conflicts
    // W3CTraceContextPropagator is the default — traceparent headers injected automatically
    provider.register({ contextManager: new StackContextManager() })

    // Register automatic instrumentations for fetch, document load, and user interactions
    registerInstrumentations({
      tracerProvider: provider,
      instrumentations: [
        new FetchInstrumentation({
          // Exclude telemetry export endpoint to prevent feedback loop
          ignoreUrls: [OTEL_PROXY_RE],
          clearTimingResources: true,
          propagateTraceHeaderCorsUrls: [SAME_ORIGIN_RE],
          applyCustomAttributesOnSpan: (span, request) => {
            try {
              const url = new URL(request instanceof Request ? request.url : String(request), window.location.origin)
              span.setAttribute('http.path', url.pathname)
            }
            catch {
              // malformed URL — skip attribute
            }
          },
        }),
        new DocumentLoadInstrumentation(),
        // Auto-creates spans for user events and links them to subsequent fetch spans
        new UserInteractionInstrumentation({ eventNames: ['click', 'submit'] }),
      ],
    })
  },
})
