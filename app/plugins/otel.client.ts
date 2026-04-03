import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { StackContextManager, WebTracerProvider } from '@opentelemetry/sdk-trace-web'

export default defineNuxtPlugin({
  name: 'otel',
  enforce: 'pre', // Run before all other plugins so OTel is ready before components mount
  setup() {
    const config = useRuntimeConfig()
    if (!config.public.otelEnabled)
      return

    const provider = new WebTracerProvider({
      resource: resourceFromAttributes({
        'service.name': 'pokedex-client',
      }),
      spanProcessors: [
        // SimpleSpanProcessor for instant trace visibility in dev
        // Use BatchSpanProcessor in production
        new SimpleSpanProcessor(
          new OTLPTraceExporter({
            url: '/api/__otel', // Proxy through Nitro to avoid CORS
          }),
        ),
      ],
    })

    // StackContextManager: no Zone.js dependency, no Vue reactivity conflicts
    provider.register({ contextManager: new StackContextManager() })
  },
})
