---
title: "feat: Adopt production OTel patterns for server instrumentation"
type: feat
status: completed
date: 2026-04-04
---

# feat: Adopt production OTel patterns for server instrumentation

## Overview

Improve the server-side OpenTelemetry setup in `server/plugins/otel.ts` by adopting 5 battle-tested patterns from `@scayle/nuxt-opentelemetry`. These changes fix span parenting, add proper semantic conventions, improve error fidelity, enable dashboard grouping by route, and reduce trace noise.

## Problem Statement / Motivation

The current server OTel plugin works but has gaps that matter in practice:

1. **Broken auto-parenting** — child spans only nest under the request span if `event.context._otelCtx` is manually passed. Any library or auto-instrumentation creating spans during a request produces orphaned traces.
2. **No route grouping** — spans use raw paths (`GET /api/pokemon/25`), making dashboard aggregation impossible. Every unique Pokemon ID is a separate "endpoint".
3. **Deprecated attributes** — `http.method` and `http.url` are deprecated. Modern tooling expects `http.request.method`, `url.path`, etc.
4. **Shallow error data** — errors only capture a truncated message string. No stack trace in the span. `afterResponse` always sets `SpanStatusCode.OK` even for 5xx.
5. **Noisy traces** — every `/_nuxt/*` static asset request generates a span, drowning out real API/SSR traces.

## Proposed Solution

Apply 5 targeted changes to `server/plugins/otel.ts` and clean up `server/utils/withSpan.ts` and `server/types.d.ts`. No new files, no new dependencies.

## Technical Considerations

### 1. `context.with()` wrapping — fix span parenting

**File:** `server/plugins/otel.ts` — `request` hook

Wrap the remainder of the request lifecycle in `context.with(trace.setSpan(ctx, span), ...)` so that `context.active()` returns the request span automatically.

**Migration strategy (two-step):**

- **Step 1:** Add `context.with()` in the plugin. Keep `event.context._otelCtx` populated temporarily — existing routes still reference it.
- **Step 2:** Remove the `parentCtx` parameter from `withSpan` and remove all 5 call-site arguments:
  - `server/api/pokemon/index.get.ts:30`
  - `server/api/pokemon/[id].get.ts:38`
  - `server/api/favorites/index.get.ts:9`
  - `server/api/favorites/index.post.ts:43`
  - `server/api/favorites/[pokemonId].delete.ts:17`

**Constraint:** The `request` hook doesn't wrap the handler — it fires before it. We cannot use `context.with()` inside a Nitro `request` hook in the same way the Scayle module patches the router handler. Instead, we must either:

- (a) Use Nitro's `request` hook to set up the span and store it, then have API route handlers run within `context.with()` via `withSpan` (current approach, already works), OR
- (b) Patch the h3 handler stack like Scayle does (more invasive)

**Recommendation:** Use approach (a) — keep the hook-based setup but add `context.with()` wrapping inside each API route's `withSpan` call. Since `withSpan` already calls `startActiveSpan`, the key fix is ensuring the request span is set as active context. We can achieve this by calling `context.with()` around the span creation in the `request` hook and ensuring it persists via AsyncLocalStorage (which `NodeTracerProvider` uses by default).

Actually, the simplest correct approach: in the `request` hook, after creating the span, use the `@opentelemetry/api` `context` API to bind the span to the async context. Since Nitro hooks run in the same async context as the handler, setting the context in the `request` hook via `trace.setSpan()` + storing it will propagate. The real fix is that `withSpan` defaults to `context.active()` — which will now return the request span if the Node async hooks context manager is working (it is, since `NodeTracerProvider.register()` installs it).

**Key insight:** `NodeTracerProvider.register()` at `otel.ts:31` already installs the `AsyncLocalStorageContextManager`. The problem is that the span is created in the `request` hook but never set as the active span for the async context. Fix: use `tracer.startActiveSpan()` instead of `tracer.startSpan()` in the request hook, which will automatically set it as active for the duration of the request.

**Wait — hooks don't wrap.** The `request` hook fires and returns. The handler runs separately. `startActiveSpan` would only be active during the hook callback, not during the handler. This is exactly why Scayle patches the router handler.

**Final approach:** Patch the h3 router handler to wrap it in `context.with()`, similar to Scayle's `instrumentation.ts:276-345`. This is the only way to make `context.active()` return the request span during handler execution. Move span creation from the `request` hook into the handler wrapper.

### 2. Route name resolution — fix dashboard grouping

**File:** `server/plugins/otel.ts` — add `beforeResponse` hook

In `beforeResponse` (NOT `afterResponse` — too late, span is about to end), read the matched route and update the span:

```ts
nitroApp.hooks.hook('beforeResponse', (event) => {
  const span = event.context._otelSpan
  if (!span)
    return

  const route = event.context.matchedRoute?.path ?? event.path
  span.updateName(`${event.method} ${route}`)
  span.setAttribute(ATTR_HTTP_ROUTE, route)
})
```

**Edge cases:**

- SSR page routes: `event.context.matchedRoute` is set by Nitro for API routes. For SSR pages, Nitro also sets this. Verify during implementation.
- If `matchedRoute` is undefined, fall back to `event.path` (no change from current behavior).

### 3. Semantic convention attributes — standards compliance

**File:** `server/plugins/otel.ts` — span creation + `afterResponse`

Replace deprecated attributes with current OTel semantic conventions. Import from `@opentelemetry/semantic-conventions` (already at `^1.40.0` in workspace).

**Span creation attributes:**
| Old | New |
|---|---|
| `http.method` | `ATTR_HTTP_REQUEST_METHOD` |
| `http.url` | `ATTR_URL_PATH` |
| _(missing)_ | `ATTR_URL_SCHEME` |
| _(missing)_ | `ATTR_CLIENT_ADDRESS` |
| _(missing)_ | `ATTR_USER_AGENT_ORIGINAL` |
| _(missing)_ | `ATTR_SERVER_ADDRESS` |
| _(missing)_ | `ATTR_NETWORK_PROTOCOL_VERSION` |

**Response attributes:**
| Old | New |
|---|---|
| `http.status_code` | `ATTR_HTTP_RESPONSE_STATUS_CODE` |

**Metrics must update in lockstep.** Lines 103, 132-136 use `http.method` and `http.route` as metric label keys. These must switch to the new attribute names simultaneously, otherwise dashboards break.

**Duration unit:** Current histogram records milliseconds. OTel semconv specifies `http.server.request.duration` in **seconds**. Change `unit: 'ms'` → `unit: 's'` and divide the recorded value by 1000.

### 4. `recordException()` + correct error status — better error traces

**File:** `server/plugins/otel.ts` — `error` hook + `afterResponse` hook

**Changes:**

- Add `span.recordException(error)` in the `error` hook to capture full stack traces as span events
- Also record `error.cause` if it's an Error (chain visibility)
- Set `ATTR_ERROR_TYPE` to `error.name`
- Fix `afterResponse`: only set `SpanStatusCode.OK` for status < 500. For 5xx, set `SpanStatusCode.ERROR`
- Add guard against double `span.end()` — Nitro fires both `error` and `afterResponse` for caught errors. Use `span.isRecording()` check before ending.

### 5. Static asset filtering — noise reduction

**File:** `server/plugins/otel.ts` — `request` hook (or handler wrapper)

Add early return for paths that should not be traced:

```ts
function shouldIgnore(path: string): boolean {
  return path.startsWith('/_nuxt')
    || path.startsWith('/_fonts')
    || path.startsWith('/__nuxt_vite_node__')
    || path === '/api/__otel'
    || path === '/favicon.ico'
}
```

This replaces the current single-path check at line 80-81.

### 6. Type cleanup (bonus)

**File:** `server/types.d.ts`

After the refactor, the H3 event context should be properly typed. If we move to the handler-wrapping approach, the context shape changes:

```ts
declare module 'h3' {
  interface H3EventContext {
    otel?: {
      span: Span
      ctx: Context
    }
  }
}
```

This replaces the scattered `_otelSpan`, `_otelCtx`, `_otelMethod`, `_otelPath`, `_otelStartTime` properties with a single typed object (matching Scayle's pattern).

## Acceptance Criteria

- [x] Child spans from `withSpan()` calls nest under the request span without passing `parentCtx`
- [x] Trace dashboard groups requests by route pattern (e.g. `GET /api/pokemon/:id`), not raw path
- [x] Span attributes use current OTel semantic conventions (`http.request.method`, `url.path`, etc.)
- [x] Metric attributes match trace attributes (no mixed old/new conventions)
- [x] Error spans include full stack traces via `recordException()`
- [x] 5xx responses are marked `SpanStatusCode.ERROR`; 4xx are `SpanStatusCode.OK`
- [x] Static asset requests (`/_nuxt/*`, `/_fonts/*`, etc.) produce no spans
- [x] `withSpan` server utility no longer requires `parentCtx` parameter
- [x] `server/types.d.ts` has complete typing for the OTel event context
- [x] Duration histogram uses seconds (not milliseconds) per semconv
- [x] No double `span.end()` warnings in console
- [x] Existing distributed tracing (client→server via `traceparent`) still works
- [x] Logs and metrics continue to emit correctly

## Dependencies & Risks

**No new dependencies.** All needed packages are already in the workspace:

- `@opentelemetry/semantic-conventions` ^1.40.0
- `@opentelemetry/api` ^1.9.1

**Risks:**

- **Handler patching (improvement 1)** is the most invasive change. It replaces the hook-based approach with direct h3 stack manipulation. If Nitro changes its internal stack structure, this breaks. Mitigate by keeping it simple and adding a console.warn if the router handler isn't found.
- **Metric attribute rename** is a breaking change for any existing dashboards/alerts. Since this is a demo app, the risk is low, but note it.
- **Duration unit change** (ms → s) changes recorded values by 1000x. Any existing dashboard panels need updating.

**Known gotcha from docs/solutions:** Aspire Dashboard only accepts protobuf encoding. Current exporters already use `-otlp-proto` packages — do not switch to `-otlp-http` during this refactor.

## References & Research

### Internal References

- Current server plugin: `server/plugins/otel.ts`
- withSpan utility: `server/utils/withSpan.ts`
- Type declarations: `server/types.d.ts`
- API routes using withSpan: `server/api/pokemon/index.get.ts:30`, `server/api/pokemon/[id].get.ts:38`, `server/api/favorites/index.get.ts:9`, `server/api/favorites/index.post.ts:43`, `server/api/favorites/[pokemonId].delete.ts:17`
- OTLP proxy (excluded from tracing): `server/api/__otel.post.ts`
- Aspire protobuf encoding solution: `docs/solutions/integration-issues/aspire-dashboard-otlp-protobuf-encoding.md`

### Reference Implementation

- Scayle handler wrapping: `nuxt-opentelemetry/src/runtime/instrumentation.ts:276-345`
- Scayle route name resolution: `nuxt-opentelemetry/src/runtime/instrumentation.ts:138-154`
- Scayle semantic conventions: `nuxt-opentelemetry/src/runtime/instrumentation.ts:287-327`
- Scayle error handling: `nuxt-opentelemetry/src/runtime/instrumentation.ts:180-271`
- Scayle asset filtering: `nuxt-opentelemetry/src/runtime/nitro/plugins/sdkInitNode.ts:16-20`

### Recommended Implementation Order

1. **Filtering** (5) — immediate noise reduction, zero risk
2. **Semantic conventions** (3) + metric attribute update — mechanical rename
3. **Error handling** (4) — add recordException, fix status logic
4. **context.with() wrapping** (1) + withSpan cleanup + type cleanup (6) — biggest behavioral change
5. **Route name resolution** (2) — depends on handler wrapping being in place
