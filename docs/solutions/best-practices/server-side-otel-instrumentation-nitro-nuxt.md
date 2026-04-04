---
title: "Server OTel instrumentation best practices for Nitro/Nuxt"
description: "Five production patterns for server-side OpenTelemetry in Nitro/Nuxt, learned from @scayle/nuxt-opentelemetry"
category: best-practices
severity: medium
tags:
  - opentelemetry
  - observability
  - distributed-tracing
  - semantic-conventions
  - nitro
  - h3
  - span-parenting
  - error-handling
components:
  - server/plugins/otel.ts
  - server/utils/withSpan.ts
  - server/types.d.ts
date: 2026-04-04
---

# Server OTel Instrumentation Best Practices for Nitro/Nuxt

## Problem

Five gaps separated hand-rolled OTel from production-grade instrumentation:

1. **Broken span parenting** -- child spans created by `withSpan()` inside API handlers were orphaned at the root instead of nesting under the request span.
2. **No route grouping** -- every request created a unique span name like `GET /api/pokemon/25`, making dashboards unusable (high cardinality).
3. **Missing semantic conventions** -- attributes used ad-hoc strings instead of `@opentelemetry/semantic-conventions` constants, breaking standard tooling.
4. **No `recordException`** -- errors set status but didn't attach stack traces, so the dashboard showed "error" with no details.
5. **No request filtering** -- dev-only noise (`/_nuxt`, `/__nuxt_vite_node__`, OTEL proxy) generated useless spans.

## Root Cause

- **Span parenting** requires `context.with()` to propagate the active span through async execution. Nitro's `request` hook fires _and returns_ before the handler runs, so `startActiveSpan` in a hook does not persist as active context during handler execution.
- **Route grouping** (`GET /api/pokemon/:id` instead of `/api/pokemon/25`) is required for aggregation in any dashboard.
- **Semantic conventions** (`ATTR_HTTP_REQUEST_METHOD`, etc.) are what Aspire, Jaeger, and Grafana key on for rendering HTTP-specific views.
- **`recordException`** adds `exception.type`, `exception.message`, and `exception.stacktrace` as span events -- the only way to get stack traces in trace UIs.
- **Filtering** prevents dev-server asset requests from drowning real traces.

## Solution

### 1. Span parenting via h3 router patching

Replaced the Nitro `request` hook with a patched h3 router handler that wraps execution in `context.with()`:

```ts
const routerIndex = nitroApp.h3App.stack.findIndex(
  layer => (layer.handler as any).__resolve__,
)
const routerLayer = nitroApp.h3App.stack[routerIndex]
const originalHandler = routerLayer.handler

nitroApp.h3App.stack.splice(routerIndex, 1, {
  ...routerLayer,
  handler: async (event) => {
    const span = tracer.startSpan(`${method} ${path}`, { attributes }, incomingCtx)
    const ctx = trace.setSpan(incomingCtx, span)
    event.context.otel = { span, ctx, startTime: performance.now(), method, path }
    return await context.with(ctx, () => originalHandler(event))
  },
})
```

Now `context.active()` returns the request span inside any handler, so `withSpan()` children nest correctly without passing `parentCtx`.

### 2. Route grouping via `beforeResponse` hook

The matched route pattern (`/api/pokemon/:id`) is only available after handler dispatch. The `beforeResponse` hook fires before span export:

```ts
nitroApp.hooks.hook('beforeResponse', (event) => {
  const route = event.context.matchedRoute?.path ?? otel.path
  otel.span.updateName(`${otel.method} ${route}`)
  otel.span.setAttribute(ATTR_HTTP_ROUTE, route)
})
```

### 3. Semantic convention attributes

All attributes now use `@opentelemetry/semantic-conventions` constants:

| Deprecated         | Current                          |
| ------------------ | -------------------------------- |
| `http.method`      | `ATTR_HTTP_REQUEST_METHOD`       |
| `http.url`         | `ATTR_URL_PATH`                  |
| `http.status_code` | `ATTR_HTTP_RESPONSE_STATUS_CODE` |

Additional attributes added: `ATTR_URL_SCHEME`, `ATTR_CLIENT_ADDRESS`, `ATTR_USER_AGENT_ORIGINAL`, `ATTR_SERVER_ADDRESS`, `ATTR_NETWORK_PROTOCOL_VERSION`.

Metric label keys must be updated in lockstep with trace attributes to avoid mixed old/new conventions that break dashboards.

### 4. `recordException` + proper error status

```ts
if (error instanceof Error) {
  otel.span.recordException(error)
  otel.span.setAttribute(ATTR_ERROR_TYPE, error.name)
  if (error.cause instanceof Error)
    otel.span.recordException(error.cause)
}
```

Only 5xx responses get `SpanStatusCode.ERROR`; 4xx gets `SpanStatusCode.OK`. Guard against double `span.end()` with `span.isRecording()`.

### 5. Static asset filtering

```ts
function shouldIgnore(path: string): boolean {
  return path.startsWith('/_nuxt')
    || path.startsWith('/_fonts')
    || path.startsWith('/__nuxt_vite_node__')
    || path === '/api/__otel'
    || path === '/favicon.ico'
}
```

## Key Insight

Nitro's `request` hook is fire-and-forget -- it runs and completes before the matched handler executes. This means `startActiveSpan` called inside a hook does **not** make that span the active context during handler execution. The only way to achieve proper span parenting is to **patch the h3 router handler** (found via `layer.handler.__resolve__`) and wrap the original handler call in `context.with(ctx, () => originalHandler(event))`. This is exactly the pattern `@scayle/nuxt-opentelemetry` uses in its `NitroInstrumentation` class.

## Server OTel Setup Checklist

- [ ] Handler wrapping uses `context.with(ctx, handler)` so child spans automatically parent under the request span
- [ ] Route name is resolved in `beforeResponse` hook via `event.context.matchedRoute?.path`, not at request start
- [ ] Span names use the resolved route pattern (e.g., `GET /api/pokemon/:id`) not the raw URL
- [ ] Semantic attributes follow current conventions: `http.request.method`, `url.path`, `http.response.status_code`
- [ ] Static assets (`/_nuxt/`, `/_fonts/`, favicons) are filtered out before span creation
- [ ] Errors call `span.recordException(error)` and set ERROR status only for 5xx responses
- [ ] `span.isRecording()` guards against double `span.end()` calls
- [ ] Provider shutdown is wired to Nitro's `close` hook to flush pending spans on exit
- [ ] W3C trace context propagation extracts incoming `traceparent` headers to link client/server spans
- [ ] Duration histogram uses seconds (not ms) per OTel semconv for `http.server.request.duration`

## Common Pitfalls

1. **Setting span name at request start** -- `event.context.matchedRoute` is not populated until h3 resolves the route. Reading it in the `request` hook gives `undefined`.

2. **Treating all non-2xx as ERROR** -- Setting `SpanStatusCode.ERROR` on 404s or 422s inflates error rates. Only 5xx responses represent server errors.

3. **Using deprecated semantic attributes** -- `http.method` and `http.status_code` are removed in semconv v1.21+. Dashboards built on old attributes break silently.

4. **Missing `context.with()` around the handler** -- Without it, spans created inside route handlers appear as disconnected root spans, breaking the trace waterfall.

5. **Tracing static assets** -- Every `/_nuxt/` chunk request generates a span. In dev this can be thousands of traces per page load.

## Best Practices

1. **Patch the h3 router handler** to wrap execution in `context.with()` -- this is the only reliable way to propagate context through Nitro's async handler chain.
2. **Defer route metadata extraction** to `beforeResponse` where matched route info is guaranteed to exist.
3. **Filter by URL prefix early** -- return before creating any span for known static paths.
4. **Guard with `span.isRecording()`** before `setAttribute` or `recordException` to respect sampling decisions.
5. **Map status codes to span status deliberately** -- 5xx = ERROR, 4xx = OK, 2xx/3xx = OK.
6. **Wire shutdown hooks** -- lost spans on process exit are a silent data gap.
7. **Inject `traceparent` on client fetches and extract on server** for end-to-end distributed traces across the Nuxt client/server boundary.

## Related Documentation

- [Aspire Dashboard OTLP protobuf encoding](../integration-issues/aspire-dashboard-otlp-protobuf-encoding.md) -- Aspire only accepts protobuf, not JSON. Use `-otlp-proto` exporter packages.
- [Server OTel production patterns plan](../../plans/2026-04-04-feat-server-otel-production-patterns-plan.md) -- Implementation plan for these patterns.
- [Client OTel auto-instrumentation plan](../../plans/2026-04-03-feat-client-otel-auto-instrumentation-plan.md) -- Companion client-side instrumentation.

## Reference Implementation

Patterns learned from [`@scayle/nuxt-opentelemetry`](https://github.com/scayle/nuxt-opentelemetry):

- Handler wrapping: `src/runtime/instrumentation.ts:276-345`
- Route name resolution: `src/runtime/instrumentation.ts:138-154`
- Error handling: `src/runtime/instrumentation.ts:180-271`
