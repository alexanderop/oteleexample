---
title: "feat: Improve OTel Tracing, Logging, and Metrics"
type: feat
status: completed
date: 2026-04-04
---

# feat: Improve OTel Tracing, Logging, and Metrics

## Overview

Enhance the existing OpenTelemetry instrumentation across three pillars — tracing, logging, and metrics — to make the Aspire Dashboard (`http://localhost:18888`) genuinely useful for debugging and observing application behavior. The original brainstorm explicitly deferred metrics and logs ("traces first, can add later"). This plan brings them in scope alongside tracing improvements.

## Problem Statement / Motivation

The current setup sends HTTP-level telemetry to Aspire but lacks application-level observability:

- **Tracing**: Server uses `SimpleSpanProcessor` (blocks on export), resources carry only `service.name`, DB spans lack SQL info, router spans are orphaned root spans
- **Logging**: Only generic HTTP request/response logs from the otel plugin — no domain logs (e.g., "Fetched 20 pokemon from PokeAPI page 3", "Created favorite: bulbasaur")
- **Metrics**: Only HTTP counters/histograms — no application metrics (PokeAPI call counts, favorites gauge, external API latency)

## Architectural Decision: Handler Access to OTel Instances

**Decision: Use the global OTel API + thin server utility wrappers.**

The `otelLogger` and `meter` are currently scoped to the plugin closure. Handlers need access for Flows 2 and 3.

**Why global API**: `logs.setGlobalLoggerProvider()` is already called at `server/plugins/otel.ts:57`. We add `metrics.setGlobalMeterProvider(meterProvider)` alongside it. Handlers then call `logs.getLogger()` / `metrics.getMeter()` without threading state through `event` or `withSpan`.

**Thin wrappers**: Create `server/utils/otelLogger.ts` and `server/utils/otelMeter.ts` to avoid repeating `@opentelemetry/api-logs` imports in every handler. These are Nitro auto-imported.

```typescript
// server/utils/otelLogger.ts
import { logs } from '@opentelemetry/api-logs'

export function getOtelLogger(name = 'nitro-server') {
  return logs.getLogger(name)
}
```

```typescript
// server/utils/otelMeter.ts
import { metrics } from '@opentelemetry/api'

export function getOtelMeter(name = 'nitro-server') {
  return metrics.getMeter(name)
}
```

## Proposed Solution

### Phase 1: Resource Enrichment + BatchSpanProcessor (no handler changes)

These are pure plugin changes with no dependencies on other flows. Resource enrichment should land first so all subsequent logs/metrics carry the enriched resource.

### Phase 2: Router Tracing Fix (client-only, independent)

Fix orphaned navigation spans — independent of server changes.

### Phase 3: Logs, Metrics, and DB Attributes (all handler files)

Requires the global API pattern from Phase 1. Single pass through all handler files.

## Technical Approach

### Phase 1: Plugin Improvements

#### 1a. Enrich Resource Attributes

**Files:** `server/plugins/otel.ts:29-31`, `app/plugins/otel.client.ts:23-26`

Add to both server and client resources:

```typescript
// server/plugins/otel.ts
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf-8'))

const resource = resourceFromAttributes({
  [ATTR_SERVICE_NAME]: 'pokedex-server',
  'service.version': pkg.version,
  'deployment.environment': import.meta.dev ? 'development' : 'production',
  'telemetry.sdk.name': 'opentelemetry',
  'telemetry.sdk.language': 'nodejs',
})
```

For the client, expose version via Nuxt runtime config:

```typescript
// nuxt.config.ts — add to runtimeConfig.public
public: {
  otelEnabled: true,
  appVersion: process.env.npm_package_version || '0.0.0',
}
```

```typescript
// app/plugins/otel.client.ts
const config = useRuntimeConfig()

const provider = new WebTracerProvider({
  resource: resourceFromAttributes({
    'service.name': 'pokedex-client',
    'service.version': config.public.appVersion,
    'deployment.environment': import.meta.dev ? 'development' : 'production',
    'telemetry.sdk.name': 'opentelemetry',
    'telemetry.sdk.language': 'webjs',
  }),
  // ...
})
```

#### 1b. Switch Server to BatchSpanProcessor (dev/prod conditional)

**File:** `server/plugins/otel.ts:33-42`

Mirror the client's conditional pattern — `SimpleSpanProcessor` in dev for instant Aspire visibility, `BatchSpanProcessor` in production:

```typescript
import { BatchSpanProcessor, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'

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
```

#### 1c. Register Global Meter Provider + Create Application Metrics

**File:** `server/plugins/otel.ts` (after meterProvider creation, ~line 71)

```typescript
import { metrics } from '@opentelemetry/api'

// Register global so handlers can access via metrics.getMeter()
metrics.setGlobalMeterProvider(meterProvider)
```

#### 1d. Create Server Utility Wrappers

**New files:** `server/utils/otelLogger.ts`, `server/utils/otelMeter.ts`

Thin wrappers as shown in the Architectural Decision section above. Auto-imported by Nitro.

---

### Phase 2: Router Tracing Fix

**File:** `app/plugins/router-tracing.client.ts:9`

Pass `context.active()` as parent so navigation spans nest under any active trace context:

```typescript
import { context } from '@opentelemetry/api'

router.beforeEach((to, from) => {
  const span = tracer.startSpan('navigation', {
    attributes: {
      'route.from': from.fullPath,
      'route.to': to.fullPath,
      'route.name': String(to.name ?? ''),
    },
  }, context.active()) // <-- nest under active context if one exists
  to.meta._otelSpan = span
})
```

**Note:** During most client-side navigations, there may be no active parent span, so this will still produce root spans in those cases. But when a navigation is triggered during a document load span or within another traced operation, it will correctly nest.

---

### Phase 3: Handler Logs, Metrics, and DB Attributes

#### 3a. Add Structured Logs to API Handlers

**Pattern:** Log after completion (success or failure). The plugin already logs request start/end. Handler logs capture **domain-specific outcomes**.

**Severity conventions:**

- INFO: Successful operations, expected behavior (including 409 "Already favorited")
- WARN: External API issues (429 rate limit, timeouts)
- ERROR: Unexpected failures (PokeAPI 5xx, DB errors)

**Example — `server/api/pokemon/index.get.ts`:**

```typescript
import { SeverityNumber } from '@opentelemetry/api-logs'
import { context } from '@opentelemetry/api'

export default defineEventHandler(async (event) => {
  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = 20
  const offset = (page - 1) * limit
  const logger = getOtelLogger()

  return withSpan('pokeapi', 'pokeapi.list', async () => {
    const response = await $fetch<{...}>(
      `https://pokeapi.co/api/v2/pokemon?offset=${offset}&limit=${limit}`,
    )

    const results = response.results.map((p) => {
      const id = Number(p.url.split('/').filter(Boolean).pop())
      return { id, name: p.name, spriteUrl: `.../${id}.png` }
    })

    logger.emit({
      context: context.active(),
      severityNumber: SeverityNumber.INFO,
      severityText: 'INFO',
      body: `Fetched ${results.length} pokemon from PokeAPI (page ${page})`,
      attributes: { 'pokemon.page': page, 'pokemon.count': results.length },
    })

    return { results, count: response.count, page, totalPages: Math.ceil(response.count / limit) }
  }, { 'pokemon.page': page, 'pokemon.limit': limit })
})
```

**All 5 handlers to update:**

| Handler                           | Log Message (success)                         | Extra Attributes                |
| --------------------------------- | --------------------------------------------- | ------------------------------- |
| `pokemon/index.get.ts`            | `Fetched {n} pokemon from PokeAPI (page {p})` | `pokemon.page`, `pokemon.count` |
| `pokemon/[id].get.ts`             | `Fetched pokemon detail: {name}`              | `pokemon.id`, `pokemon.name`    |
| `favorites/index.get.ts`          | `Listed {n} favorites`                        | `favorites.count`               |
| `favorites/index.post.ts`         | `Created favorite: {name}`                    | `pokemon.id`, `pokemon.name`    |
| `favorites/[pokemonId].delete.ts` | `Deleted favorite: {id}`                      | `pokemon.id`                    |

#### 3b. Add Application-Level Metrics

**Instruments to create (lazily via `getOtelMeter()`):**

Create a shared metrics file `server/utils/appMetrics.ts`:

```typescript
let _instruments: ReturnType<typeof createInstruments> | null = null

function createInstruments() {
  const meter = getOtelMeter()
  return {
    pokeapiCallCount: meter.createCounter('pokeapi.request.count', {
      description: 'Number of requests to PokeAPI',
    }),
    pokeapiDuration: meter.createHistogram('pokeapi.request.duration', {
      description: 'PokeAPI response latency',
      unit: 's',
    }),
    favoritesChanged: meter.createUpDownCounter('app.favorites.count', {
      description: 'Change in favorites count (+1 on create, -1 on delete)',
    }),
    otelProxyErrors: meter.createCounter('otel.proxy.export.errors', {
      description: 'OTLP proxy export failures',
    }),
  }
}

export function getAppMetrics() {
  if (!_instruments)
    _instruments = createInstruments()
  return _instruments
}
```

**Recording in handlers:**

| Handler                           | Metric                                                 | How                                                                                     |
| --------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `pokemon/index.get.ts`            | `pokeapi.request.count` +1, `pokeapi.request.duration` | `performance.now()` before/after `$fetch`, record with `{ 'pokeapi.endpoint': 'list' }` |
| `pokemon/[id].get.ts`             | `pokeapi.request.count` +1, `pokeapi.request.duration` | Same pattern with `{ 'pokeapi.endpoint': 'detail' }`                                    |
| `favorites/index.post.ts`         | `app.favorites.count` +1                               | After successful insert                                                                 |
| `favorites/[pokemonId].delete.ts` | `app.favorites.count` -1                               | After successful delete                                                                 |
| `__otel.post.ts`                  | `otel.proxy.export.errors` +1                          | In the existing `.catch()` block                                                        |

**PokeAPI latency recording pattern (inside withSpan callback):**

```typescript
const start = performance.now()
const response = await $fetch<{...}>(`https://pokeapi.co/api/v2/pokemon/...`)
const duration = (performance.now() - start) / 1000
getAppMetrics().pokeapiDuration.record(duration, { 'pokeapi.endpoint': 'list' })
getAppMetrics().pokeapiCallCount.add(1, { 'pokeapi.endpoint': 'list' })
```

**Why UpDownCounter for favorites (not ObservableGauge):** An ObservableGauge would query the DB every 5 seconds (the metric export interval). The UpDownCounter avoids periodic DB load. It resets on process restart, which is acceptable for a dev observability demo.

#### 3c. Add `db.statement` to Drizzle Spans

**Files:** `server/api/favorites/index.get.ts`, `index.post.ts`, `[pokemonId].delete.ts`

Add hand-written SQL approximations as `db.statement` attribute. Drizzle does not expose generated SQL at the call site, so these are semantic descriptions following OTel `db.statement` conventions:

| Handler                           | `db.statement` value                                                    |
| --------------------------------- | ----------------------------------------------------------------------- |
| `favorites/index.get.ts`          | `SELECT * FROM favorites`                                               |
| `favorites/index.post.ts`         | `INSERT INTO favorites (pokemon_id, name, sprite_url) VALUES (?, ?, ?)` |
| `favorites/[pokemonId].delete.ts` | `DELETE FROM favorites WHERE pokemon_id = ?`                            |

**Example:**

```typescript
return withSpan('drizzle', 'db.favorites.list', () => {
  const results = db.select().from(favorites).all()
  return { favorites: results }
}, { 'db.system': 'sqlite', 'db.statement': 'SELECT * FROM favorites' })
```

## Acceptance Criteria

### Functional Requirements

- [x] Server uses `BatchSpanProcessor` in production, `SimpleSpanProcessor` in dev
- [x] Both server and client resources include `service.version`, `deployment.environment`, `telemetry.sdk.name`, `telemetry.sdk.language`
- [x] `metrics.setGlobalMeterProvider()` is called in the server otel plugin
- [x] All 5 API handlers emit structured OTel log records on completion
- [x] PokeAPI handlers record `pokeapi.request.count` and `pokeapi.request.duration` metrics
- [x] Favorites POST/DELETE handlers update `app.favorites.count` UpDownCounter
- [x] `__otel.post.ts` records `otel.proxy.export.errors` on catch
- [x] All 3 favorites handlers include `db.statement` attribute in their spans
- [x] Router tracing passes `context.active()` as parent context
- [x] All new telemetry is visible in Aspire Dashboard (traces, logs, metrics views)
- [x] Redundant plugin-level request/response logs removed (domain logs in handlers are sufficient)
- [x] Client traces use protobuf encoding (`exporter-trace-otlp-proto`) so Aspire accepts them

### Quality Gates

- [x] `pnpm lint` passes
- [x] `pnpm typecheck` passes
- [x] Existing tests pass (41/41)
- [x] No new dependencies required (all APIs available in current `@opentelemetry/api` version)

## Implementation Order

```
Phase 1 (plugin-only, no handler changes):
  1a. Enrich resource attributes (server + client + nuxt.config.ts)
  1b. Switch server to BatchSpanProcessor (dev/prod conditional)
  1c. Register global meter provider
  1d. Create server/utils/otelLogger.ts + otelMeter.ts + appMetrics.ts

Phase 2 (client-only, independent):
  2.  Fix router tracing parent context

Phase 3 (all handler files, depends on Phase 1):
  3a. Add structured logs to all 5 API handlers
  3b. Add application metrics to handlers + __otel.post.ts
  3c. Add db.statement to favorites handler spans
```

## Files to Modify

| File                                         | Phase      | Changes                                                   |
| -------------------------------------------- | ---------- | --------------------------------------------------------- |
| `server/plugins/otel.ts`                     | 1a, 1b, 1c | Resource attrs, BatchSpanProcessor, global meter provider |
| `app/plugins/otel.client.ts`                 | 1a         | Resource attrs                                            |
| `nuxt.config.ts`                             | 1a         | `public.appVersion` runtime config                        |
| `server/utils/otelLogger.ts`                 | 1d         | **New** — thin wrapper                                    |
| `server/utils/otelMeter.ts`                  | 1d         | **New** — thin wrapper                                    |
| `server/utils/appMetrics.ts`                 | 1d         | **New** — application metric instruments                  |
| `app/plugins/router-tracing.client.ts`       | 2          | Add `context.active()` parent                             |
| `server/api/pokemon/index.get.ts`            | 3a, 3b     | Logs + PokeAPI metrics                                    |
| `server/api/pokemon/[id].get.ts`             | 3a, 3b     | Logs + PokeAPI metrics                                    |
| `server/api/favorites/index.get.ts`          | 3a, 3c     | Logs + db.statement                                       |
| `server/api/favorites/index.post.ts`         | 3a, 3b, 3c | Logs + favorites counter + db.statement                   |
| `server/api/favorites/[pokemonId].delete.ts` | 3a, 3b, 3c | Logs + favorites counter + db.statement                   |
| `server/api/__otel.post.ts`                  | 3b         | OTLP proxy error counter                                  |
| `server/types.d.ts`                          | 1a         | Update H3EventContext type if needed                      |

## References & Research

### Internal References

- Server OTel plugin: `server/plugins/otel.ts`
- Client OTel plugin: `app/plugins/otel.client.ts`
- withSpan utility: `server/utils/withSpan.ts`
- Router tracing: `app/plugins/router-tracing.client.ts`
- Aspire protobuf encoding gotcha: `docs/solutions/integration-issues/aspire-dashboard-otlp-protobuf-encoding.md`
- Server OTel best practices: `docs/solutions/best-practices/server-side-otel-instrumentation-nitro-nuxt.md`
- Original brainstorm: `docs/brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md`

### Verified Capabilities

- `@opentelemetry/api` exports `metrics.setGlobalMeterProvider` (verified in installed version)
- `BatchSpanProcessor` already imported in `@opentelemetry/sdk-trace-base`
- No new npm packages needed
