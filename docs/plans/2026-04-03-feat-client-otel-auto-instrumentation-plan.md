---
title: "feat: Add client-side OTel auto-instrumentation and distributed tracing"
type: feat
status: completed
date: 2026-04-03
brainstorm: docs/brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md
prior_plan: docs/plans/2026-04-03-feat-nuxt-otel-aspire-pokemon-plan.md
---

# feat: Add Client-Side OTel Auto-Instrumentation and Distributed Tracing

## Overview

The client-side OTel setup currently has a `WebTracerProvider` and a single manual `withSpan` call. There is zero automatic instrumentation — no fetch tracing, no page-load timing, no router navigation spans, and no distributed trace linking between browser and server. This plan adds auto-instrumentation for fetch, document-load, and router navigation, enables W3C trace context propagation for end-to-end distributed traces, and fixes server-side span nesting.

## Problem Statement / Motivation

The Aspire Dashboard currently shows server-side traces only. Client-side activity is invisible except for one manually instrumented button click. For an OTel demo app, this is a major gap:

- **All `$fetch`/`useFetch` calls** in composables (`pokemon.ts`, `favorites.ts`) produce no client spans
- **Page load performance** (TTFB, DOM processing, resource loading) is not captured
- **Route navigations** (SPA transitions) are invisible
- **Client and server spans are disconnected** — no shared trace ID, so you can't follow a user action from browser through server to PokeAPI/SQLite
- **Server child spans are orphaned** — `tracer.startSpan()` in the request hook doesn't set active context, so `withSpan` calls in API routes create independent root spans

## Proposed Solution

### Phase 0: Verify Proxy + ofetch Assumptions (Pre-requisite)

Two critical assumptions must be verified before implementation:

**1. Are client traces reaching Aspire?**
The client exporter uses `@opentelemetry/exporter-trace-otlp-http` which sends **JSON**. The proxy (`server/api/__otel.post.ts`) forwards raw body to Aspire. Aspire requires **protobuf** and returns HTTP 415 for JSON — but the proxy swallows all errors with `.catch(() => {})`.

**Verification:** Temporarily log the Aspire response status in the proxy. If 415, client traces have been silently dropped this whole time.

**Fix options:**

- a) Switch client exporter to `@opentelemetry/exporter-trace-otlp-proto` — but this uses Node.js APIs (`Buffer`, `http`) unavailable in browsers
- b) Have the proxy **re-export** using the server-side OTel SDK instead of forwarding raw bytes — decode client JSON, re-export as protobuf
- c) Configure Aspire to accept JSON (if supported in newer versions)
- d) Keep JSON exporter on client, have proxy forward as-is, and verify Aspire's HTTP endpoint actually accepts JSON at `/v1/traces` (the documented protobuf requirement may only apply to gRPC)

**Recommended:** Option (d) first — verify empirically whether Aspire's HTTP endpoint at port 4318 accepts JSON. The documented issue was specifically about the gRPC endpoint. OTLP/HTTP spec supports both JSON and protobuf. If Aspire HTTP rejects JSON too, fall back to option (b).

**2. Does `ofetch` (`$fetch`) delegate to native `window.fetch` in browsers?**
`@opentelemetry/instrumentation-fetch` monkey-patches `window.fetch`. If `ofetch` bypasses it, auto-instrumentation silently produces zero spans.

**Verification:** Check ofetch source or add a temporary `window.fetch` wrapper to confirm delegation. (ofetch does use native `fetch` in browsers — but verify against the installed version.)

### Phase 1: Fix Server Span Nesting

**Goal:** Make server request spans active context so API route `withSpan` calls nest correctly as children.

**Files:** `server/plugins/otel.ts`

**Current problem (line 83):**

```typescript
const span = tracer.startSpan(`${method} ${path}`, { attributes })
event.context._otelSpan = span
```

This creates a span but does NOT set it as the active context. Downstream `withSpan('pokeapi', ...)` calls in API routes start their own root spans.

**Fix approach:** Since Nitro hooks don't provide a single callback wrapping the request lifecycle (needed for `startActiveSpan`), use `AsyncLocalStorage` or manual context binding:

```typescript
import { context, trace } from '@opentelemetry/api'

// In request hook:
const span = tracer.startSpan(`${method} ${path}`, { attributes })
const ctx = trace.setSpan(context.active(), span)
event.context._otelSpan = span
event.context._otelCtx = ctx

// Then API routes need to run within that context.
```

**Challenge:** Nitro's hook architecture means we can't wrap handler execution in `context.with()` from the `request` hook. Two options:

- a) Switch from Nitro plugin hooks to an **H3 middleware** (`server/middleware/otel.ts`) using `defineEventHandler` which wraps the handler call
- b) Update `server/utils/withSpan.ts` to read `event.context._otelCtx` and use it as the parent context explicitly

Option (b) is simpler and doesn't change the architecture:

```typescript
// server/utils/withSpan.ts — add optional parent context
export function withSpan<T>(tracerName: string, name: string, fn: (span: Span) => T | Promise<T>, attributes?: Attributes, parentCtx?: Context) {
  const tracer = trace.getTracer(tracerName)
  const ctx = parentCtx ?? context.active()
  return tracer.startActiveSpan(name, {}, ctx, (span) => { ... })
}
```

Then in API routes, pass `event.context._otelCtx` to `withSpan`.

**Acceptance:**

- [x] Server request spans appear as parents of API route spans in Aspire
- [x] `GET /api/pokemon` shows `pokeapi.list` as a child span
- [x] `POST /api/favorites` shows `db.favorites.insert` as a child span

---

### Phase 2: Client Fetch Auto-Instrumentation + Distributed Tracing

**Goal:** Auto-trace all `$fetch` calls, inject `traceparent` headers, connect client and server spans into single distributed traces.

**New packages:**

```
@opentelemetry/instrumentation-fetch
@opentelemetry/instrumentation-document-load
@opentelemetry/instrumentation
```

Add to `pnpm-workspace.yaml` catalog and `package.json` dependencies.

**File:** `app/plugins/otel.client.ts`

```typescript
import { registerInstrumentations } from '@opentelemetry/instrumentation'
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load'
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch'

// After provider.register():
registerInstrumentations({
  tracerProvider: provider,
  instrumentations: [
    new FetchInstrumentation({
      // All API calls are same-origin (relative paths through Nuxt proxy),
      // so traceparent is injected by default. No CORS config needed.
      clearTimingResources: true,
      ignoreUrls: [/\/api\/__otel/], // CRITICAL: exclude telemetry export to prevent feedback loop
    }),
    new DocumentLoadInstrumentation(),
  ],
})
```

**W3C Propagator:** The `WebTracerProvider.register()` defaults to `W3CTraceContextPropagator` in SDK v2.x when no propagator is specified. Verify this is the case — if so, no explicit registration needed. If not:

```typescript
import { W3CTraceContextPropagator } from '@opentelemetry/core'

provider.register({
  contextManager: new StackContextManager(),
  propagator: new W3CTraceContextPropagator(),
})
```

**Server-side context extraction (`server/plugins/otel.ts`):**

```typescript
import { context as otelContext, propagation, ROOT_CONTEXT } from '@opentelemetry/api'

// In request hook:
const headers = getHeaders(event)
const extractedContext = propagation.extract(ROOT_CONTEXT, headers)
const span = tracer.startSpan(`${method} ${path}`, { attributes }, extractedContext)
```

The `NodeTracerProvider.register()` also defaults to `W3CTraceContextPropagator`, so extraction should work without explicit propagator registration.

**`/api/__otel` exclusion:** The server request hook already skips `/api/__otel` (line 79). The fetch instrumentation `ignoreUrls` ensures no client span is created for it either. No feedback loop.

**Acceptance:**

- [x] Clicking a Pokemon card generates a fetch span in the browser
- [x] That fetch span and the server request span share the same trace ID in Aspire
- [x] The server span is a child of the client fetch span
- [x] No spans are created for `/api/__otel` POST calls
- [x] `documentLoad` and `documentFetch` spans appear for initial page load

---

### Phase 3: Router Navigation Tracing

**Goal:** Create spans for SPA route changes so navigation timing is visible in Aspire.

**File:** New `app/plugins/router-tracing.client.ts`

```typescript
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
    // Store on the route meta for afterEach to retrieve
    to.meta._otelSpan = span
  })

  router.afterEach((to, _from, failure) => {
    const span = to.meta._otelSpan as import('@opentelemetry/api').Span | undefined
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
```

**SSR note:** This plugin is `.client.ts` so it only runs in the browser. SSR navigations are server-rendered and already traced by the Nitro plugin.

**Note on `useFetch` during navigation:** When navigating to `/pokemon/[id]`, Nuxt's `useFetch` fires before the page mounts. The router span and the fetch span will share the same root trace but may not have a parent-child relationship since `StackContextManager` doesn't propagate across async boundaries. This is acceptable — they will still appear in the same trace view in Aspire.

**Acceptance:**

- [x] Navigating between pages creates `navigation` spans with from/to paths
- [x] Failed navigations (e.g., aborted by guard) show ERROR status
- [x] Back/forward browser navigation also creates spans

---

### Phase 4: BatchSpanProcessor for Production

**Goal:** Reduce network overhead by batching spans, while keeping `SimpleSpanProcessor` for dev (instant visibility).

**File:** `app/plugins/otel.client.ts`

```typescript
import { BatchSpanProcessor, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'

const isDev = import.meta.dev

const spanProcessor = isDev
  ? new SimpleSpanProcessor(exporter)
  : new BatchSpanProcessor(exporter, {
      scheduledDelayMillis: 2000,
      maxExportBatchSize: 64,
      maxQueueSize: 256,
    })
```

**Page unload handling:** `BatchSpanProcessor` in the browser automatically flushes on `visibilitychange` and `pagehide` events (the `disableAutoFlushOnDocumentHide` option defaults to `false`). This covers tab close and navigation away. No additional code needed.

**For this demo app:** Since the goal is dev-time observability with Aspire, `SimpleSpanProcessor` is fine for now. Add the conditional so the pattern is demonstrated but dev behavior is unchanged.

**Acceptance:**

- [x] In dev mode, spans appear instantly in Aspire (SimpleSpanProcessor)
- [x] In production build, spans are batched (verify with network tab — fewer, larger POST requests to `/api/__otel`)

---

## Technical Considerations

### ofetch Compatibility

`ofetch` (used by Nuxt's `$fetch`) delegates to native `window.fetch` in browsers. The `@opentelemetry/instrumentation-fetch` patches `window.fetch`, so all `$fetch` calls will be automatically instrumented. Verify this works in Phase 2 before proceeding.

### SSR Boundary

On first page load (SSR), data-fetching happens server-side. The client OTel plugin initializes after hydration. This means the very first page load's data fetches produce server spans only — no client parent. This is inherent to SSR and acceptable. After hydration, all subsequent client-side navigations and fetches are fully traced.

### StackContextManager Limitations

`StackContextManager` doesn't propagate context across async boundaries. This means:

- Fetch instrumentation works fine (it handles its own parent-child linking internally)
- Router navigation spans and data-fetch spans won't have automatic parent-child relationships
- This is acceptable for the demo; Zone.js would fix it but adds ~100KB and Vue reactivity conflicts

### Document Load Noise

`DocumentLoadInstrumentation` creates `resourceFetch` spans for every JS/CSS chunk Nuxt loads. This can produce 20-50 spans per page load. Consider disabling resource-level spans if the Aspire trace view becomes too noisy. For a demo, the noise demonstrates the feature well.

### User Interaction Instrumentation (Deferred)

`@opentelemetry/instrumentation-user-interaction` is **not included** in this plan because:

- It conflicts with manual `withSpan` calls (duplicate spans for the same click)
- Span names are generic (`click on BUTTON`) without semantic value
- The fetch auto-instrumentation already captures the most important user actions (API calls triggered by interactions)
- Can be added later if click-level visibility is desired

### Duplicate withSpan Utilities

`app/utils/tracing.ts` and `server/utils/withSpan.ts` have different signatures. This plan doesn't unify them since client and server have different context-passing needs (server needs parent context from event, client relies on auto-propagation).

## Dependencies & Risks

| Risk                                                         | Likelihood | Impact                                     | Mitigation                                             |
| ------------------------------------------------------------ | ---------- | ------------------------------------------ | ------------------------------------------------------ |
| Aspire HTTP endpoint rejects JSON                            | Medium     | Client traces silently dropped             | Verify in Phase 0; fallback to proxy re-export         |
| ofetch doesn't use native fetch                              | Low        | Zero auto-instrumentation                  | Verify in Phase 0; fallback to ofetch interceptor      |
| StackContextManager doesn't link router spans to fetch spans | Known      | Minor — spans in same trace but no nesting | Acceptable; document as limitation                     |
| Too many document-load resource spans                        | Medium     | Noisy traces in Aspire                     | Can disable resourceFetch in config                    |
| Nitro hook can't set active span context                     | Known      | Server child spans don't nest              | Solved with explicit parent context passing in Phase 1 |

## Implementation Order

```
Phase 0 → Phase 1 → Phase 2 → Phase 3 → Phase 4
 verify     server    client     router    batch
 assumptions nesting  auto-inst  tracing   processor
```

Phases 3 and 4 are independent of each other and can be done in either order. Phases 1 and 2 must be sequential because distributed tracing (Phase 2) needs server nesting (Phase 1) to work properly.

## Files to Modify

| File                                         | Phase | Changes                                                  |
| -------------------------------------------- | ----- | -------------------------------------------------------- |
| `server/api/__otel.post.ts`                  | 0     | Temporarily log Aspire response for verification         |
| `server/plugins/otel.ts`                     | 1, 2  | `startSpan` → context-aware, add `propagation.extract()` |
| `server/utils/withSpan.ts`                   | 1     | Accept optional parent context parameter                 |
| `server/api/pokemon/index.get.ts`            | 1     | Pass `event.context._otelCtx` to `withSpan`              |
| `server/api/pokemon/[id].get.ts`             | 1     | Pass `event.context._otelCtx` to `withSpan`              |
| `server/api/favorites/index.get.ts`          | 1     | Pass `event.context._otelCtx` to `withSpan`              |
| `server/api/favorites/index.post.ts`         | 1     | Pass `event.context._otelCtx` to `withSpan`              |
| `server/api/favorites/[pokemonId].delete.ts` | 1     | Pass `event.context._otelCtx` to `withSpan`              |
| `app/plugins/otel.client.ts`                 | 2, 4  | Add auto-instrumentations, conditional batch processor   |
| `app/plugins/router-tracing.client.ts`       | 3     | **New file** — router navigation spans                   |
| `pnpm-workspace.yaml`                        | 2     | Add instrumentation packages to catalog                  |
| `package.json`                               | 2     | Add instrumentation packages to dependencies             |

## Success Metrics

After all phases:

1. Open Aspire Dashboard → Traces → see a single trace spanning browser click → server request → PokeAPI call, connected by one trace ID
2. Navigate between Pokemon pages → see `navigation` spans in Aspire
3. Initial page load → see `documentLoad` and `documentFetch` spans
4. All server spans properly nested (request → API route → external call/DB query)

## References

- [OpenTelemetry Web SDK](https://opentelemetry.io/docs/languages/js/getting-started/browser/)
- [OTel instrumentation-fetch](https://www.npmjs.com/package/@opentelemetry/instrumentation-fetch)
- [OTel instrumentation-document-load](https://www.npmjs.com/package/@opentelemetry/instrumentation-document-load)
- Prior plan: `docs/plans/2026-04-03-feat-nuxt-otel-aspire-pokemon-plan.md`
- Aspire protobuf issue: `docs/solutions/integration-issues/aspire-dashboard-otlp-protobuf-encoding.md`
- Article reference: OneUptime "How to Integrate OpenTelemetry Web Tracing in a Vue.js Application" (Feb 2026)
