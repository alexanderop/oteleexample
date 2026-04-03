import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { registerInstrumentations } from '@opentelemetry/instrumentation'
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load'
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { BatchSpanProcessor, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { StackContextManager, WebTracerProvider } from '@opentelemetry/sdk-trace-web'

const OTEL_PROXY_RE = /\/api\/__otel/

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

    const provider = new WebTracerProvider({
      resource: resourceFromAttributes({
        'service.name': 'pokedex-client',
      }),
      spanProcessors: [
        // SimpleSpanProcessor for instant visibility in dev; BatchSpanProcessor in production
        import.meta.dev
          ? new SimpleSpanProcessor(exporter)
          : new BatchSpanProcessor(exporter, {
              scheduledDelayMillis: 2000,
              maxExportBatchSize: 64,
              maxQueueSize: 256,
            }),
      ],
    })

    // StackContextManager: no Zone.js dependency, no Vue reactivity conflicts
    // W3CTraceContextPropagator is the default — traceparent headers injected automatically
    provider.register({ contextManager: new StackContextManager() })

    // Register automatic instrumentations for fetch and document load
    registerInstrumentations({
      tracerProvider: provider,
      instrumentations: [
        new FetchInstrumentation({
          // Exclude telemetry export endpoint to prevent feedback loop
          ignoreUrls: [OTEL_PROXY_RE],
          clearTimingResources: true,
        }),
        new DocumentLoadInstrumentation(),
      ],
    })
  },
})
