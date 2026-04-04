# Research: OpenTelemetry Setup Improvements

**Date:** 2026-04-04
**Status:** Complete

## Problem Statement

The Nuxt 4 Pokedex app has a full OTel stack (traces, metrics, logs on both client and server), but was not yet evaluated against current SDK 2.x best practices, semantic conventions, and known pitfalls. This research identifies concrete improvements across every layer.

## Key Findings

### SDK Version Status

The project already uses **SDK 2.x** (`sdk-trace-base: ^2.6.1`) and the breaking changes are applied correctly:
- `resourceFromAttributes()` used instead of `new Resource()` ✅
- `spanProcessors: [...]` in provider constructor ✅

One 2.x change **not yet applied**: `browserDetector` moved to `@opentelemetry/opentelemetry-browser-detector` — the client plugin does not use browser resource detection at all.

---

## Critical Fixes (High Priority)

### 1. Server logs use `SimpleLogRecordProcessor` in all environments

`server/plugins/otel.ts` switches between Simple/Batch span processors per env, but the `LoggerProvider` always uses `SimpleLogRecordProcessor`. Under load this blocks the event loop.

```typescript
// server/plugins/otel.ts
const loggerProvider = new LoggerProvider({
  resource,
  processors: [
    import.meta.dev
      ? new SimpleLogRecordProcessor(new OTLPLogExporter({ url: `${endpoint}/v1/logs` }))
      : new BatchLogRecordProcessor(new OTLPLogExporter({ url: `${endpoint}/v1/logs` })),
  ],
})
```

### 2. Missing `severityText` in log emissions

`server/utils/otelLogger.ts` sets `severityNumber` but not `severityText`. The OTLP spec says both should be present.

```typescript
// server/utils/otelLogger.ts
export function logInfo(body: string, attributes?: Attributes) {
  getOtelLogger().emit({
    context: context.active(),
    severityNumber: SeverityNumber.INFO,
    severityText: 'INFO', // add this
    body,
    attributes,
  })
}
export function logError(body: string, attributes?: Attributes) {
  getOtelLogger().emit({
    context: context.active(),
    severityNumber: SeverityNumber.ERROR,
    severityText: 'ERROR', // add this
    body,
    attributes,
  })
}
```

### 3. Client `BatchSpanProcessor` missing `exportTimeoutMillis`

Default is 30 seconds — way too long for a browser proxy. On a slow/down Aspire instance this hangs.

```typescript
// app/plugins/otel.client.ts
new BatchSpanProcessor(exporter, {
  scheduledDelayMillis: 2000,
  maxExportBatchSize: 64,
  maxQueueSize: 256,
  exportTimeoutMillis: 10000, // add: 10s is safer for browser
})
```

### 4. Page unload causes span loss

Spans queued in `BatchSpanProcessor` are lost when the user navigates away (browser kills the queue). Add a `visibilitychange` listener in `app/plugins/otel.client.ts`:

```typescript
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    provider.shutdown() // flushes remaining spans
  }
})
```

### 5. `deployment.environment` attribute uses old unstable key

Both `server/plugins/otel.ts` and `app/plugins/otel.client.ts` use the string `'deployment.environment'`. The stable semconv key (v1.26+) is `ATTR_DEPLOYMENT_ENVIRONMENT_NAME` from `@opentelemetry/semantic-conventions`.

---

## Important Improvements (Medium Priority)

### 6. Add `browserDetector` resource detection on the client

Install the new package and merge detected resources:

```bash
pnpm add @opentelemetry/opentelemetry-browser-detector
```

```typescript
// app/plugins/otel.client.ts
import { browserDetector } from '@opentelemetry/opentelemetry-browser-detector'
import { detectResources, resourceFromAttributes } from '@opentelemetry/resources'

const serviceResource = resourceFromAttributes({ 'service.name': 'pokedex-client', ... })
const detectedResource = await detectResources({ detectors: [browserDetector] })
const resource = serviceResource.merge(detectedResource)
```

Adds `browser.language`, `browser.mobile`, `browser.platform`, `browser.brands` to all client spans.

### 7. Add server resource detectors

`server/plugins/otel.ts` builds the resource manually. Merge detected resources to get `host.name`, `os.type`, `process.pid`, `process.runtime.version`:

```typescript
import { detectResources, envDetector, hostDetector, osDetector, processDetector } from '@opentelemetry/resources'

const serviceResource = resourceFromAttributes({ [ATTR_SERVICE_NAME]: 'pokedex-server', ... })
const detectedResource = detectResources({
  detectors: [envDetector, hostDetector, osDetector, processDetector],
})
const resource = serviceResource.merge(detectedResource)
```

**Important:** always include `envDetector` when listing detectors explicitly, otherwise `OTEL_SERVICE_NAME` env var is ignored.

### 8. Add `advice.explicitBucketBoundaries` to the duration histogram

`server/plugins/otel.ts` creates `httpRequestDuration` without explicit bucket boundaries. Default buckets don't match the OTel HTTP semconv spec recommendation for seconds:

```typescript
const httpRequestDuration = meter.createHistogram('http.server.request.duration', {
  description: 'Duration of HTTP server requests',
  unit: 's',
  advice: {
    explicitBucketBoundaries: [0.005, 0.01, 0.025, 0.05, 0.075, 0.1, 0.25, 0.5, 0.75, 1, 2.5, 5, 7.5, 10],
  },
})
```

### 9. Add `@opentelemetry/instrumentation-user-interaction` on the client

Auto-creates spans for user events (clicks, submits) and links them to subsequent fetch spans — complete user-action → API call traces:

```bash
pnpm add @opentelemetry/instrumentation-user-interaction
```

```typescript
// app/plugins/otel.client.ts
import { UserInteractionInstrumentation } from '@opentelemetry/instrumentation-user-interaction'

registerInstrumentations({
  instrumentations: [
    new FetchInstrumentation({ ignoreUrls: [OTEL_PROXY_RE], clearTimingResources: true }),
    new DocumentLoadInstrumentation(),
    new UserInteractionInstrumentation({ eventNames: ['click', 'submit'] }),
  ],
})
```

### 10. Add metrics export interval tuning

`server/plugins/otel.ts` exports metrics every **5 seconds** (`exportIntervalMillis: 5000`). This is noisy for production. 30 seconds is a good middle ground.

### 11. Set `OTEL_SEMCONV_STABILITY_OPT_IN` env var

When contrib instrumentation packages are added, they default to old semconv. Set this to avoid mismatches:

```bash
# .env
OTEL_SEMCONV_STABILITY_OPT_IN=http
```

---

## Nice-to-Have Improvements (Lower Priority)

### 12. Add client-side sampling for production

Currently no sampler is configured on the client (`AlwaysOn` by default). For production:

```typescript
// app/plugins/otel.client.ts
import { ParentBasedSampler, TraceIdRatioBasedSampler } from '@opentelemetry/sdk-trace-web'

const provider = new WebTracerProvider({
  sampler: import.meta.dev
    ? undefined
    : new ParentBasedSampler({ root: new TraceIdRatioBasedSampler(0.1) }),
})
```

### 13. Add WARN/DEBUG log levels to `otelLogger.ts`

Only `logInfo` and `logError` exist. Adding `logWarn`/`logDebug` improves debugging without changing architecture.

### 14. Add runtime metrics (Node.js memory/GC)

`server/utils/otelMeter.ts` could expose an observable gauge for heap memory:

```typescript
meter.createObservableGauge('nodejs.memory.heap_used', { unit: 'By' }, (result) => {
  result.observe(process.memoryUsage().heapUsed)
})
```

### 15. Add Nitro `close` hook to flush spans on server shutdown

```typescript
// server/plugins/otel.ts
nitroApp.hooks.hook('close', async () => {
  await tracerProvider.shutdown()
  await loggerProvider.shutdown()
  await meterProvider.shutdown()
})
```

---

## Codebase Patterns

The project follows a consistent pattern:

- `server/plugins/otel.ts` — registers all three providers (traces, logs, metrics) and instruments the h3/Nitro lifecycle
- `app/plugins/otel.client.ts` — WebTracerProvider with StackContextManager (correct for Vue/no Zone.js)
- `server/utils/withSpan.ts` and `app/utils/tracing.ts` — generic span wrappers, both handle sync/async via duck-type thenable check
- `server/utils/appMetrics.ts` — lazy-initialized metrics instruments

The dual Simple/Batch processor pattern (dev vs prod) exists for spans but is missing for logs.

---

## Recommended Approach

Implement in phases:

**Phase 1 — Quick wins (< 1 hour total):**
- Add `severityText` to `logInfo`/`logError` (#2)
- Add `exportTimeoutMillis: 10000` to client BatchSpanProcessor (#3)
- Add `visibilitychange` flush listener (#4)
- Switch server `LoggerProvider` to `BatchLogRecordProcessor` in prod (#1)
- Set `OTEL_SEMCONV_STABILITY_OPT_IN=http` in `.env` (#11)

**Phase 2 — Enrichment (a few hours):**
- Add `browserDetector` on the client (#6)
- Add server resource detectors (#7)
- Fix `deployment.environment` attribute to use stable semconv key (#5)
- Add `advice.explicitBucketBoundaries` to duration histogram (#8)

**Phase 3 — New capabilities:**
- Add `@opentelemetry/instrumentation-user-interaction` (#9)
- Add Nitro `close` hook for graceful shutdown (#15)
- Add client-side sampler for production (#12)
- Add runtime metrics observables (#14)

---

## Sources

- [OTel JS SDK 2.0 announcement](https://opentelemetry.io/blog/2025/otel-js-sdk-2-0/) — SDK 2.x breaking changes and new patterns
- [SDK 2.x upgrade guide](https://github.com/open-telemetry/opentelemetry-js/blob/main/doc/upgrade-to-2.x.md) — `resourceFromAttributes`, `browserDetector` package move
- [OTel HTTP semconv spec](https://opentelemetry.io/docs/specs/semconv/http/http-metrics/) — recommended histogram bucket boundaries
- [BatchSpanProcessor Noop Span bug #4922](https://github.com/open-telemetry/opentelemetry-js/issues/4922) — silent span drop bug in 1.25.x
- [CORS requirements sendBeacon #3062](https://github.com/open-telemetry/opentelemetry-js/issues/3062) — why CORS proxy is the right choice
- [Sampling milestones 2025](https://opentelemetry.io/blog/2025/sampling-milestones/) — ParentBased sampler guidance, TraceIdRatioBased deprecation
- [Nuxt OTel issue #24002](https://github.com/nuxt/nuxt/issues/24002) — no native Nuxt OTel support; Nitro plugin is the right approach
- [Browser Phase 1 project](https://github.com/open-telemetry/community/blob/main/projects/browser-phase-1.md) — browser instrumentation still experimental
