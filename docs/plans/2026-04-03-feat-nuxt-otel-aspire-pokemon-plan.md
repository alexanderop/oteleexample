---
title: "feat: Nuxt Pokemon Pokedex with OpenTelemetry + Aspire Dashboard"
type: feat
status: completed
date: 2026-04-03
brainstorm: docs/brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md
---

# feat: Nuxt Pokemon Pokedex with OpenTelemetry + Aspire Dashboard

## Enhancement Summary

**Deepened on:** 2026-04-03
**Sections enhanced:** All 5 phases + architecture
**Review agents used:** TypeScript reviewer, Performance oracle, Security sentinel, Architecture strategist, Code simplicity reviewer, Frontend races reviewer, Context7 OTel docs

### Key Improvements

1. **Updated to OTel JS SDK 2.x API** — `resourceFromAttributes()` instead of deprecated `new Resource()`, `spanProcessors` constructor option
2. **Simplified from ~25 to ~19 files** — removed over-abstractions (tracedQuery wrapper, PokemonGrid, FavoriteButton, Pagination components, useSpan composable, favorites check route)
3. **Fixed critical bugs** — span lifecycle (never ended), async type safety, race conditions (pagination, double-click, OTel init timing)
4. **Hardened security** — OTLP proxy input validation, body size limits, Docker port binding to localhost, route parameter validation
5. **Use `SimpleSpanProcessor`** for local dev (instant trace visibility vs 5s delay)
6. **Use `StackContextManager`** instead of Zone.js (avoids Vue reactivity conflicts, saves ~40KB)

### New Considerations Discovered

- Client OTLP proxy needs fire-and-forget semantics with timeout (telemetry is best-effort)
- PokeAPI sprite URLs can be constructed deterministically — avoids N+1 fetches on list page
- SSR traceparent propagation adds complexity with diminishing returns for a demo — made optional
- `defineCachedEventHandler` hides traces from Aspire — counterproductive for an observability demo

---

## Overview

Build a Nuxt 4 Pokemon Pokedex app that showcases full OpenTelemetry instrumentation with the .NET Aspire Dashboard for local dev observability. Users can browse Pokemon (via PokeAPI), view details, and save favorites to SQLite. The primary value is demonstrating how OTel works across Nuxt's SSR boundary with reusable Vue composables.

## Problem Statement / Motivation

Developers working with Nuxt/Vue lack practical examples of how to integrate OpenTelemetry for full-stack observability. The .NET Aspire Dashboard provides an excellent free, local trace viewer but has no JavaScript/Nuxt examples. This project bridges that gap with a realistic app that generates interesting traces across API calls, database queries, and client-side navigation.

## Proposed Solution

### Architecture

```
┌─────────────────────────────────────────────────────┐
│  Browser (Vue/Nuxt Client)                          │
│  ┌─────────────┐  ┌──────────────────────────────┐  │
│  │ Pokemon UI  │  │ OTel Client Plugin           │  │
│  │ Pages/Comps │  │ useTracing()                 │  │
│  └──────┬──────┘  └──────────┬───────────────────┘  │
│         │                    │                       │
│         │ fetch /api/*       │ POST /api/__otel      │
└─────────┼────────────────────┼───────────────────────┘
          │                    │
┌─────────┼────────────────────┼───────────────────────┐
│  Nitro Server                │                       │
│  ┌──────┴──────┐  ┌─────────┴────────────────────┐  │
│  │ API Routes  │  │ OTel Server Plugin           │  │
│  │ /api/pokemon│  │ request/afterResponse hooks   │  │
│  │ /api/favs   │  │ OTLP HTTP Exporter           │  │
│  └──────┬──────┘  └──────────┬───────────────────┘  │
│         │                    │                       │
│  ┌──────┴──────┐             │ OTLP/HTTP             │
│  │ Drizzle ORM │             │                       │
│  │ SQLite      │             │                       │
│  └─────────────┘             │                       │
└──────────────────────────────┼───────────────────────┘
                               │
┌──────────────────────────────┴───────────────────────┐
│  Aspire Dashboard (Docker)                           │
│  :18888 UI  │  :4318 OTLP HTTP receiver              │
└──────────────────────────────────────────────────────┘
```

### Key Design Decisions

| Decision                 | Choice                                                       | Rationale                                                                   |
| ------------------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Client OTLP export       | Proxy through Nitro (`/api/__otel`)                          | Aspire does not support CORS config for OTLP endpoints                      |
| SSR trace propagation    | Optional (not in MVP)                                        | Adds complexity; server + client traces appear independently in Aspire      |
| Favorites schema         | Denormalize name + sprite_url                                | Pokedex page renders without re-fetching PokeAPI                            |
| PokeAPI caching          | None (plain `defineEventHandler`)                            | Caching hides traces from Aspire — counterproductive for observability demo |
| Sprite URLs              | Construct deterministically                                  | Avoids N+1 fetches (20 extra HTTP requests per page)                        |
| Aspire auth              | `DOTNET_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS=true`            | Local dev only, no friction                                                 |
| OTel failure mode        | Default SDK behavior (warn + drop)                           | App works fine without Aspire running                                       |
| Pagination               | 20 items, URL query param `?page=1`                          | SSR-compatible, shareable URLs                                              |
| Span processor           | `SimpleSpanProcessor`                                        | Instant trace visibility for dev (no 5s batch delay)                        |
| Context manager (client) | `StackContextManager`                                        | Avoids Zone.js conflicts with Vue reactivity, saves ~40KB bundle            |
| OTel SDK API             | 2.x (`resourceFromAttributes`, `spanProcessors` constructor) | Current API, `new Resource()` is removed in 2.x                             |

## Technical Approach

### Phase 1: Database + API Layer

Set up Drizzle ORM with SQLite and all Nitro API routes.

#### 1.1 Drizzle ORM + SQLite Setup

**Files to create:**

- `server/database/schema.ts` — Drizzle schema
- `server/utils/db.ts` — Singleton DB instance
- `drizzle.config.ts` — Drizzle Kit config

**Schema:**

```typescript
// server/database/schema.ts
import { int, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const favorites = sqliteTable('favorites', {
  id: int('id').primaryKey({ autoIncrement: true }),
  pokemonId: int('pokemon_id').notNull().unique(),
  name: text('name').notNull(),
  spriteUrl: text('sprite_url').notNull(),
  createdAt: int('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
})
```

**DB singleton:**

```typescript
// server/utils/db.ts
import { drizzle } from 'drizzle-orm/better-sqlite3'
import * as schema from '../database/schema'

export const db = drizzle('data/pokedex.db', { schema })
```

**Packages:** `drizzle-orm`, `better-sqlite3`, `drizzle-kit` (dev), `@types/better-sqlite3` (dev)

**SQLite file:** `data/pokedex.db` (gitignored). Created on first Drizzle push.

### Research Insights — Database

**Input validation:** Add Zod validation on the favorites POST body to prevent stored XSS and content injection:

```typescript
import { z } from 'zod'

const favoriteSchema = z.object({
  pokemonId: z.number().int().positive().max(100000),
  name: z.string().min(1).max(50).regex(/^[a-z0-9-]+$/),
  spriteUrl: z.string().url().startsWith('https://raw.githubusercontent.com/PokeAPI/'),
})
```

**Packages:** Add `zod` as a dependency.

#### 1.2 Nitro API Routes

**Pokemon proxy routes:**

- `server/api/pokemon/index.get.ts` — List Pokemon (paginated)
  - Query params: `?page=1&limit=20`
  - Proxies to `https://pokeapi.co/api/v2/pokemon?offset=0&limit=20`
  - Constructs sprite URLs deterministically: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`
  - Returns: `{ results: [{ id, name, spriteUrl }], count, page, totalPages }`
  - **No caching** — every request generates a visible trace in Aspire

- `server/api/pokemon/[id].get.ts` — Get Pokemon detail
  - Validates `id` parameter: must be positive integer or lowercase alpha string
  - Proxies to `https://pokeapi.co/api/v2/pokemon/:id`
  - Returns: `{ id, name, spriteUrl, types, height, weight, stats, abilities }`

### Research Insights — API Routes

**Route parameter validation (security):** All `[id]` and `[pokemonId]` params must be validated:

```typescript
// server/api/pokemon/[id].get.ts
const id = getRouterParam(event, 'id')
if (!/^\d+$/.test(id!) && !/^[a-z-]+$/.test(id!)) {
  throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
}
```

```typescript
// server/api/favorites/[pokemonId].delete.ts
const pokemonId = Number(getRouterParam(event, 'pokemonId'))
if (!Number.isInteger(pokemonId) || pokemonId < 1) {
  throw createError({ statusCode: 400, statusMessage: 'Invalid Pokemon ID' })
}
```

**Favorites CRUD routes:**

- `server/api/favorites/index.get.ts` — List all favorites
  - Returns: `{ favorites: [{ id, pokemonId, name, spriteUrl, createdAt }] }`

- `server/api/favorites/index.post.ts` — Add favorite
  - Body validated with Zod schema (see above)
  - Returns: `{ favorite: { ... } }` or 409 if duplicate

- `server/api/favorites/[pokemonId].delete.ts` — Remove favorite
  - Validates pokemonId as positive integer
  - Returns: 204 No Content

#### 1.3 Drizzle Migrations

```typescript
// drizzle.config.ts
import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: './server/database/schema.ts',
  out: './server/database/migrations',
  dbCredentials: { url: 'data/pokedex.db' },
})
```

Add npm scripts: `"db:generate": "drizzle-kit generate"`, `"db:push": "drizzle-kit push"`, `"db:studio": "drizzle-kit studio"`

---

### Phase 2: Vue Pages + UI

Minimal functional UI using existing UnoCSS setup. Inline small components into pages to reduce indirection and make the code more educational.

#### 2.1 Pages

- `app/pages/index.vue` — Redirect to `/pokemon` or serve as landing
- `app/pages/pokemon/index.vue` — Pokemon list with grid and inline pagination (prev/next buttons)
- `app/pages/pokemon/[id].vue` — Pokemon detail with inline favorite button (heart toggle)
- `app/pages/pokedex.vue` — User's favorites list with unfavorite option

#### 2.2 Components

- `app/components/PokemonCard.vue` — Card with sprite, name, type badges (reused on list + pokedex pages)

### Research Insights — UI

**Simplicity:** Inline the grid layout, pagination buttons, and favorite button directly into the pages. For a demo app, fewer files = more clarity. The audience learns more from seeing everything in one page than from tracing through component imports.

#### 2.3 Composables

- `app/composables/pokemon.ts` — `usePokemonList(page)`, `usePokemon(id)` wrapping `useFetch`
- `app/composables/favorites.ts` — Simple composable using `useFetch` + `$fetch` (no Pinia store needed for this scale)

### Research Insights — State & Data Fetching

**Pagination race condition fix:** Rapid page clicking causes stale data. Use `AbortController`:

```typescript
// app/composables/pokemon.ts
export function usePokemonList() {
  const page = ref(1)
  const data = ref(null)
  const pending = ref(false)
  let controller: AbortController | null = null

  async function fetchPage(newPage: number) {
    if (controller)
      controller.abort()
    controller = new AbortController()
    const { signal } = controller

    page.value = newPage
    pending.value = true
    try {
      const result = await $fetch('/api/pokemon', { query: { page: newPage }, signal })
      if (!signal.aborted)
        data.value = result
    }
    catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError')
        return
      throw e
    }
    finally {
      if (!signal.aborted)
        pending.value = false
    }
  }

  fetchPage(1) // initial load
  return { data, pending, page, fetchPage }
}
```

**Double-click favorite race condition fix:** Guard with a pending state:

```typescript
// app/composables/favorites.ts
const pendingIds = ref(new Set<number>())

async function toggleFavorite(pokemon: { id: number, name: string, spriteUrl: string }) {
  if (pendingIds.value.has(pokemon.id))
    return // refuse while in-flight
  pendingIds.value.add(pokemon.id)
  try {
    // ... toggle logic
  }
  finally {
    pendingIds.value.delete(pokemon.id)
  }
}
```

Disable the favorite button while `pendingIds.has(pokemonId)`.

#### 2.4 Layout Updates

Update `app/layouts/default.vue` to include a nav bar with links: **Pokemon** | **My Pokedex**

---

### Phase 3: OpenTelemetry Instrumentation

The core showcase. Server plugin with request/afterResponse hooks + client plugin + reusable composable. OTel spans are created inline in API routes for maximum educational value.

#### 3.1 OTel Packages

```
@opentelemetry/api
@opentelemetry/sdk-trace-node
@opentelemetry/sdk-trace-base
@opentelemetry/sdk-trace-web
@opentelemetry/exporter-trace-otlp-http
@opentelemetry/resources
@opentelemetry/semantic-conventions
```

**Not needed:** `@opentelemetry/context-zone` (using `StackContextManager` instead — saves ~40KB, avoids Zone.js/Vue conflicts)

Add to pnpm catalog under an `otel` group in `pnpm-workspace.yaml`.

#### 3.2 Server-Side OTel Plugin

**File:** `server/plugins/otel.ts`

Handles provider setup, request tracing via hooks (not separate middleware), and graceful shutdown.

```typescript
// server/plugins/otel.ts
import { SpanStatusCode, trace } from '@opentelemetry/api'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { ATTR_SERVICE_NAME } from '@opentelemetry/semantic-conventions'

export default defineNitroPlugin((nitroApp) => {
  const config = useRuntimeConfig()

  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      [ATTR_SERVICE_NAME]: 'pokedex-server',
    }),
    spanProcessors: [
      new SimpleSpanProcessor(
        new OTLPTraceExporter({
          url: `${config.otelEndpoint}/v1/traces`,
        })
      ),
    ],
  })

  provider.register()

  const tracer = trace.getTracer('nitro-server')

  // Auto-trace all API requests
  nitroApp.hooks.hook('request', (event) => {
    const path = getRequestURL(event).pathname
    if (path === '/api/__otel')
      return

    const method = getMethod(event)
    const span = tracer.startSpan(`${method} ${path}`, {
      attributes: {
        'http.method': method,
        'http.url': path,
      },
    })
    event.context._otelSpan = span
  })

  // End spans after response (works on success AND error)
  nitroApp.hooks.hook('afterResponse', (event) => {
    const span = event.context._otelSpan
    if (span) {
      span.setAttribute('http.status_code', getResponseStatus(event))
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()
    }
  })

  // Also end spans on error
  nitroApp.hooks.hook('error', (error, { event }) => {
    if (event) {
      const span = event.context._otelSpan
      if (span) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: String(error) })
        span.end()
      }
    }
  })

  // Graceful shutdown
  nitroApp.hooks.hook('close', async () => {
    await provider.shutdown()
  })
})
```

### Research Insights — Server OTel

**Why hooks instead of middleware:** The original plan split span lifecycle across `server/middleware/tracing.ts` (start) and `server/plugins/otel.ts` (end). This violates co-location — resource acquisition and release should live together. Using Nitro's `request`/`afterResponse`/`error` hooks in the plugin keeps everything in one file and eliminates the risk of forgetting to end spans.

**Type augmentation:** Add to `server/types.d.ts`:

```typescript
import type { Span } from '@opentelemetry/api'

declare module 'h3' {
  interface H3EventContext {
    _otelSpan?: Span
  }
}
```

**Why `SimpleSpanProcessor`:** For local dev, `BatchSpanProcessor` delays traces by up to 5 seconds (default `scheduledDelayMillis`). Developers click, wait, see nothing in Aspire, think it is broken. `SimpleSpanProcessor` sends spans immediately — instant feedback. Add a comment: `// Use BatchSpanProcessor in production for performance`.

#### 3.3 Client-Side OTel Plugin

**File:** `app/plugins/otel.client.ts`

```typescript
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
// app/plugins/otel.client.ts
import { WebTracerProvider } from '@opentelemetry/sdk-trace-web'
import { StackContextManager } from '@opentelemetry/sdk-trace-web'

export default defineNuxtPlugin({
  name: 'otel',
  enforce: 'pre', // Run before all other plugins — ensures OTel is ready before components mount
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
          })
        ),
      ],
    })

    // StackContextManager: no Zone.js dependency, no Vue reactivity conflicts
    provider.register({ contextManager: new StackContextManager() })
  },
})
```

### Research Insights — Client OTel

**Why `enforce: 'pre'`:** Without it, components may mount before the provider is registered. `trace.getTracer()` returns a no-op tracer if no provider is registered yet — spans silently vanish with no errors. `enforce: 'pre'` guarantees the plugin runs before component setup.

**Why `StackContextManager` over Zone.js:** Zone.js monkey-patches `Promise`, `setTimeout`, and all async APIs globally. Vue 3's reactivity system uses `Promise.resolve()` for `nextTick` and microtask scheduling. Zone.js wrapping causes: (1) ~40KB additional bundle size, (2) every reactive effect flush carries OTel context, creating confusing parent-child relationships in traces, (3) potential scheduling conflicts. Since spans are created manually via `useTracing().withSpan()`, automatic async propagation is unnecessary.

**Why `SimpleSpanProcessor`:** Same reasoning as server — instant visibility. For production, switch to `BatchSpanProcessor` with `visibilitychange`/`pagehide` flush handlers.

#### 3.4 OTLP Proxy Route (CORS Solution)

**File:** `server/api/__otel.post.ts`

Receives OTLP HTTP trace data from the browser and forwards to Aspire. Fire-and-forget with timeout — telemetry is best-effort.

```typescript
// server/api/__otel.post.ts
export default defineEventHandler(async (event) => {
  assertMethod(event, 'POST')

  const body = await readRawBody(event)
  if (!body) {
    throw createError({ statusCode: 400, statusMessage: 'Empty body' })
  }

  // Reject oversized payloads (OTLP batches should be small)
  if (body.length > 512_000) {
    throw createError({ statusCode: 413, statusMessage: 'Payload too large' })
  }

  const config = useRuntimeConfig()

  // Fire-and-forget with timeout — trace data is best-effort
  $fetch(`${config.otelEndpoint}/v1/traces`, {
    method: 'POST',
    headers: {
      'Content-Type': getHeader(event, 'content-type') || 'application/json',
    },
    body,
    timeout: 3000,
  }).catch(() => {
    // Silently drop — Aspire being down should not affect the app
  })

  return { ok: true }
})
```

### Research Insights — OTLP Proxy Security

**SSRF mitigation:** The endpoint URL comes from `runtimeConfig` (frozen at startup), not raw `process.env`. This prevents runtime URL manipulation. The URL is validated through Nuxt's config layer.

**Body size limit:** 512KB is generous for OTLP trace batches. Prevents memory exhaustion from oversized POST bodies.

**Fire-and-forget:** The `$fetch` is intentionally not awaited. Telemetry export should never block the response to the client. The `.catch(() => {})` prevents unhandled promise rejections when Aspire is down.

**Content-Type forwarding:** The original plan hardcoded `application/json`, but the OTel SDK may send `application/x-protobuf`. Forward the original header.

#### 3.5 Reusable Composable

**File:** `app/composables/tracing.ts`

```typescript
import type { Attributes, Span } from '@opentelemetry/api'
// app/composables/tracing.ts
import { SpanStatusCode, trace } from '@opentelemetry/api'

// Overloads for correct sync/async return types
export function useTracing(scopeName = 'pokedex-app') {
  const tracer = trace.getTracer(scopeName)

  function withSpan<T>(name: string, fn: (span: Span) => Promise<T>, attributes?: Attributes): Promise<T>
  function withSpan<T>(name: string, fn: (span: Span) => T, attributes?: Attributes): T
  function withSpan<T>(
    name: string,
    fn: (span: Span) => T | Promise<T>,
    attributes?: Attributes,
  ): T | Promise<T> {
    return tracer.startActiveSpan(name, (span) => {
      if (attributes)
        span.setAttributes(attributes)
      try {
        const result = fn(span)
        // Duck-type check for thenables (works cross-realm, unlike instanceof Promise)
        if (result != null && typeof (result as any).then === 'function') {
          return (result as Promise<unknown>)
            .then((v) => { span.setStatus({ code: SpanStatusCode.OK }); return v })
            .catch((e: unknown) => {
              span.setStatus({ code: SpanStatusCode.ERROR, message: e instanceof Error ? e.message.slice(0, 200) : 'Unknown error' })
              throw e
            })
            .finally(() => span.end()) as T
        }
        span.setStatus({ code: SpanStatusCode.OK })
        span.end()
        return result
      }
      catch (e: unknown) {
        span.setStatus({ code: SpanStatusCode.ERROR, message: e instanceof Error ? e.message.slice(0, 200) : 'Unknown error' })
        span.end()
        throw e
      }
    })
  }

  return { tracer, withSpan }
}
```

### Research Insights — Composable

**Type-safe overloads:** The original plan used `as T` cast which hides a type lie. Overloads give callers correct return types based on whether the callback is sync or async.

**Duck-type Promise check:** `instanceof Promise` fails for cross-realm promises and thenables. `typeof result.then === 'function'` is the correct check.

**Error message sanitization:** Truncate to 200 chars and use `e.message` (not full stack trace) to prevent sensitive data leakage into traces.

**`Attributes` type:** Use `@opentelemetry/api`'s `Attributes` type instead of `Record<string, string>` — OTel attributes support `string | number | boolean | Array<...>`.

**No separate `useSpan` composable:** The original plan had a `useSpan()` for component lifecycle tracing that created zero-duration marker spans. These produce no useful timing data and clutter the dashboard. For a demo, inline `useTracing().withSpan()` calls in pages where needed — more educational.

#### 3.6 Inline DB Query Tracing (No Wrapper)

Instead of a `traced-query.ts` abstraction, inline OTel spans directly in API route handlers. This is more educational — readers see the raw OTel API:

```typescript
// Example: server/api/favorites/index.get.ts
import { SpanStatusCode, trace } from '@opentelemetry/api'

export default defineEventHandler((event) => {
  const tracer = trace.getTracer('drizzle')

  return tracer.startActiveSpan('db.favorites.list', (span) => {
    span.setAttribute('db.system', 'sqlite')
    try {
      const results = db.select().from(favorites).all()
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()
      return { favorites: results }
    }
    catch (e: unknown) {
      span.setStatus({ code: SpanStatusCode.ERROR, message: String(e) })
      span.end()
      throw e
    }
  })
})
```

### Research Insights — Query Tracing

**Why inline over wrapper:** The `tracedQuery` abstraction hid the OTel API behind another layer. For a demo/showcase app, seeing `tracer.startActiveSpan('db.favorites.insert', (span) => { ... })` directly in route handlers is more instructive. There are only 3-4 DB operations — a wrapper is premature abstraction.

**Context linking:** The server plugin's `request` hook creates a parent span. If `startActiveSpan` is called within the same async context, child spans automatically parent to the request span — no manual context linking needed.

**Sync API for better-sqlite3:** The original plan declared `tracedQuery` as `async` but `better-sqlite3` is synchronous. Remove `async` — wrapping sync calls in promises adds unnecessary microtask overhead.

#### 3.7 SSR-to-Client Trace Propagation (Optional Enhancement)

This is an **optional** advanced feature. Without it, server and client spans appear independently in Aspire (both are visible, just not linked). Adding it later is straightforward.

If implemented:

**Server-side** (add to `server/plugins/otel.ts` via `render:html` hook):

- Inject `<meta name="traceparent" content="00-{traceId}-{spanId}-01">` into `<head>`

**Client-side** (in `app/plugins/otel.client.ts`):

- Read meta tag **once** at init, then **remove it** from DOM (prevents stale reads on client navigations)

### Research Insights — Trace Propagation

**Why optional:** This adds ~30 lines of non-obvious code across two files and requires understanding the W3C Trace Context spec. For a demo, server and client traces appearing separately in Aspire is already valuable. The complexity:benefit ratio is low.

**Stale traceparent bug:** If the meta tag is not removed after reading, client-side navigations (no new SSR render) will read the old traceparent and incorrectly parent new spans to a stale trace. Always `meta.remove()` after consumption.

---

### Phase 4: Aspire Dashboard + Docker

#### 4.1 Docker Compose

**File:** `docker-compose.yml`

```yaml
services:
  aspire-dashboard:
    image: mcr.microsoft.com/dotnet/aspire-dashboard:9.0
    container_name: aspire-dashboard
    ports:
      - '127.0.0.1:18888:18888' # Dashboard UI (localhost only)
      - '127.0.0.1:4317:18889' # OTLP gRPC (localhost only)
      - '127.0.0.1:4318:18890' # OTLP HTTP (localhost only)
    environment:
      - DOTNET_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS=true
```

### Research Insights — Docker Security

**Bind to 127.0.0.1:** Docker Desktop on macOS binds published ports to `0.0.0.0` by default, making them accessible to other machines on the local network. Binding to `127.0.0.1` ensures only localhost can access the dashboard and OTLP endpoints. Without this, anyone on the same WiFi could view all traces or flood the OTLP receiver.

**Port mapping note:** Aspire's internal OTLP ports are 18889 (gRPC) and 18890 (HTTP), NOT the standard 4317/4318. The `docker-compose.yml` maps them to standard ports for convenience.

#### 4.2 Runtime Config

**In `nuxt.config.ts`:**

```typescript
runtimeConfig: {
  otelEndpoint: 'http://localhost:4318', // server-only
  public: {
    otelEnabled: true, // client + server
  },
}
```

#### 4.3 .env Example

**File:** `.env.example`

```
# OpenTelemetry
NUXT_OTEL_ENDPOINT=http://localhost:4318
NUXT_PUBLIC_OTEL_ENABLED=true
```

---

### Phase 5: Developer Experience

#### 5.1 gitignore Updates

Add to `.gitignore`:

```
data/
*.db
```

#### 5.2 Package Scripts

Add to `package.json`:

```json
{
  "scripts": {
    "dev": "nuxt dev",
    "dev:full": "docker compose up -d && nuxt dev",
    "db:generate": "drizzle-kit generate",
    "db:push": "drizzle-kit push",
    "db:studio": "drizzle-kit studio",
    "aspire:up": "docker compose up -d",
    "aspire:down": "docker compose down"
  }
}
```

#### 5.3 README Section

Add a quick-start section:

```
1. pnpm install
2. pnpm aspire:up          # Start Aspire Dashboard (~300MB image, first pull takes a minute)
3. pnpm db:push            # Create SQLite tables
4. pnpm dev                # Start Nuxt dev server
5. Open http://localhost:3000       # App
6. Open http://localhost:18888      # Aspire Dashboard (traces)
```

### Research Insights — Developer Experience

**Startup order:** If the developer runs `pnpm dev` before `pnpm aspire:up`, OTel will try to export to an endpoint that does not exist. With `SimpleSpanProcessor`, this will log a warning per span. This is acceptable — the warning tells the developer to start Aspire. With `BatchSpanProcessor`, failures would be batched and less visible.

**`dev:full` script:** Combines `docker compose up -d` + `nuxt dev` for a single-command start.

## Acceptance Criteria

### Functional Requirements

- [ ] Pokemon list page shows paginated Pokemon with sprites (20 per page)
- [ ] Pokemon detail page shows name, sprite, types, height, weight, stats
- [ ] User can favorite/unfavorite Pokemon from the detail page
- [ ] Pokedex page shows all favorited Pokemon
- [ ] User can unfavorite from the Pokedex page
- [ ] Favorites persist across page reloads (SQLite)
- [ ] Favorite button is disabled while toggle is in-flight (no double-click race)
- [ ] Rapid pagination does not display stale data

### OTel Requirements

- [ ] Server-side spans appear in Aspire for every Nitro API call (auto-traced via hooks)
- [ ] Server-side spans include DB query spans as children
- [ ] Client-side spans can be created via `useTracing().withSpan()`
- [ ] Client OTLP data proxied through `/api/__otel` (no CORS issues)
- [ ] Traces appear instantly in Aspire (SimpleSpanProcessor)
- [ ] App works without Aspire running (OTel silently drops spans)
- [ ] OTel can be disabled via `NUXT_PUBLIC_OTEL_ENABLED=false`

### Infrastructure Requirements

- [ ] `docker compose up` starts Aspire Dashboard with no auth prompt
- [ ] Aspire Dashboard accessible at `http://localhost:18888`
- [ ] Docker ports bound to 127.0.0.1 only
- [ ] SQLite DB auto-created on `drizzle-kit push`

### Security Requirements

- [ ] Route parameters validated (positive integer or valid Pokemon name)
- [ ] Favorites POST body validated with Zod schema
- [ ] OTLP proxy rejects empty bodies and payloads > 512KB
- [ ] Error messages in spans truncated to 200 chars (no stack traces)

## File Tree (New/Modified Files)

```
oteleexample/
├── docker-compose.yml                          # NEW
├── drizzle.config.ts                           # NEW
├── .env.example                                # NEW
├── app/
│   ├── components/
│   │   └── PokemonCard.vue                     # NEW (only component)
│   ├── composables/
│   │   ├── tracing.ts                          # NEW — useTracing() with overloads
│   │   ├── pokemon.ts                          # NEW — usePokemonList (with AbortController)
│   │   └── favorites.ts                        # NEW — simple composable with pending guard
│   ├── layouts/
│   │   └── default.vue                         # MODIFIED — add nav bar
│   ├── pages/
│   │   ├── index.vue                           # MODIFIED — redirect to /pokemon
│   │   ├── pokemon/
│   │   │   ├── index.vue                       # NEW — list + inline grid/pagination
│   │   │   └── [id].vue                        # NEW — detail + inline favorite button
│   │   └── pokedex.vue                         # NEW — Favorites
│   └── plugins/
│       └── otel.client.ts                      # NEW — Browser OTel init (enforce: 'pre')
├── server/
│   ├── api/
│   │   ├── __otel.post.ts                      # NEW — OTLP proxy (fire-and-forget)
│   │   ├── pokemon/
│   │   │   ├── index.get.ts                    # NEW — List Pokemon
│   │   │   └── [id].get.ts                     # NEW — Pokemon detail
│   │   └── favorites/
│   │       ├── index.get.ts                    # NEW — List favorites
│   │       ├── index.post.ts                   # NEW — Add favorite (Zod validated)
│   │       └── [pokemonId].delete.ts           # NEW — Remove favorite
│   ├── database/
│   │   └── schema.ts                           # NEW — Drizzle schema
│   ├── plugins/
│   │   └── otel.ts                             # NEW — Node OTel init + request/afterResponse hooks
│   ├── types.d.ts                              # NEW — H3EventContext augmentation
│   └── utils/
│       └── db.ts                               # NEW — Drizzle singleton
├── nuxt.config.ts                              # MODIFIED — runtimeConfig
├── package.json                                # MODIFIED — deps + scripts
└── pnpm-workspace.yaml                         # MODIFIED — catalog entries
```

**Total: 19 new files, 4 modified files** (reduced from 25 in original plan)

## Dependencies & Risks

| Risk                                 | Impact                         | Mitigation                                                                       |
| ------------------------------------ | ------------------------------ | -------------------------------------------------------------------------------- |
| PokeAPI rate limiting during SSR     | Broken pages                   | Add `defineCachedEventHandler` if it becomes an issue (commented out by default) |
| OTel SDK bundle size in client       | Larger JS payload              | Dynamic import the OTel plugin; `StackContextManager` saves ~40KB vs Zone.js     |
| `better-sqlite3` native module       | Build issues on some platforms | Document Node.js version requirement (20+)                                       |
| Aspire Dashboard image size (~300MB) | Slow first `docker compose up` | Document the pull time expectation in README                                     |
| OTel JS SDK breaking changes         | Import errors                  | Pin to specific versions in pnpm catalog                                         |

## References & Research

### Internal References

- Existing composable pattern: `app/composables/user.ts` (Pinia setup store with HMR)
- Existing API route pattern: `server/api/pageview.ts` (defineEventHandler)
- Existing Dockerfile: `Dockerfile` (multi-stage Node 20 Alpine)
- Brainstorm: `docs/brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md`

### External References

- [Aspire Dashboard standalone Docker](https://learn.microsoft.com/en-us/dotnet/aspire/fundamentals/dashboard/standalone)
- [OpenTelemetry JS SDK 2.x migration guide](https://github.com/open-telemetry/opentelemetry-js/blob/main/doc/upgrade-to-2.x.md)
- [OpenTelemetry JS SDK — confirmed `resourceFromAttributes` API](https://github.com/open-telemetry/opentelemetry-js)
- [Drizzle ORM SQLite docs](https://orm.drizzle.team/docs/get-started/sqlite-new)
- [PokeAPI docs](https://pokeapi.co/docs/v2)
- [Nuxt 4 server routes](https://nuxt.com/docs/guide/directory-structure/server)
