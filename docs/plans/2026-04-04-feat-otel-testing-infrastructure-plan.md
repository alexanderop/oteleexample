---
title: "feat: Add OpenTelemetry testing infrastructure"
type: feat
status: in-progress
date: 2026-04-04
---

# Add OpenTelemetry Testing Infrastructure

## Overview

The project has full OTel instrumentation (server + client) but zero tests. This plan adds comprehensive testing using vitest with two environments:

- **Node env** — server-side OTel code (`withSpan`, plugin hooks, API route tracing, context propagation)
- **Browser mode** — client-side OTel code (`withSpan`, client plugin, router tracing)

The testing approach follows patterns proven in `@scayle/nuxt-opentelemetry` (vendored at `nuxt-opentelemetry/`): real `InMemorySpanExporter` + `SimpleSpanProcessor` to capture spans and assert on attributes, status codes, and parent-child relationships. No mocking of OTel internals.

## Problem Statement / Motivation

- Zero test coverage on the most critical infrastructure code in the project
- OTel instrumentation is subtle — silent failures (wrong parent, missing attributes, swallowed errors) are invisible until you check the Aspire dashboard manually
- The `withSpan` utility handles sync/async via duck-type thenable check — easy to break with refactoring
- Context propagation (W3C `traceparent` extraction, `context.with()` wrapping) is the foundation of distributed tracing and has no automated verification
- The `@scayle/nuxt-opentelemetry` module already demonstrates that OTel code is highly testable with `InMemorySpanExporter`

## Proposed Solution

### Architecture: Two Vitest Projects

```
vitest.config.ts              ← workspace config with two projects
├── project: "server"         ← environment: 'node'
│   ├── server/utils/withSpan.test.ts
│   ├── server/utils/shouldIgnore.test.ts
│   ├── server/api/__otel.post.test.ts
│   └── tests/server/          ← integration tests (plugin, routes)
└── project: "client"         ← environment: 'happy-dom' (or @vitest/browser with playwright)
    ├── app/utils/tracing.test.ts
    └── tests/client/          ← plugin + router tracing tests
```

### Key Design Decisions

| Decision           | Choice                                             | Rationale                                                                                                                                                                                                                                        |
| ------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Test runner        | Vitest                                             | Already used by nuxt-opentelemetry, native ESM, fast                                                                                                                                                                                             |
| Server env         | `node`                                             | Server code runs in Node, needs `AsyncHooksContextManager`                                                                                                                                                                                       |
| Client env         | `happy-dom` first, browser mode later              | `withSpan` and `getTracer` only need `@opentelemetry/api` (no browser APIs). Plugin tests need DOM but can use happy-dom for registration logic. Full browser mode (Playwright) can be added later for fetch/document-load instrumentation tests |
| Span assertion     | `InMemorySpanExporter`                             | Real spans, real attributes — no OTel mocking. Proven by `@scayle/nuxt-opentelemetry`                                                                                                                                                            |
| Auto-imports       | Direct imports from `h3` / `@opentelemetry/api`    | Avoids needing full Nuxt test environment for unit tests. Integration tests can use `@nuxt/test-utils` later                                                                                                                                     |
| Plugin testability | Extract pure functions, test plugin as integration | Extract `shouldIgnore()` to its own file. Test hook logic via `nitro-test-utils` or direct handler invocation                                                                                                                                    |

---

## Technical Approach

### Phase 1: Infrastructure Setup

#### 1.1 Add dependencies to pnpm catalog and package.json

**`pnpm-workspace.yaml`** — add to `catalogs.dev`:

```yaml
catalogs:
  dev:
    vitest: ^3.2.1
    '@vitest/coverage-v8': ^3.2.1
    happy-dom: ^18.0.1
  test:
    '@opentelemetry/context-async-hooks': ^2.5.0
```

**`package.json`** — add devDependencies:

```json
{
  "devDependencies": {
    "vitest": "catalog:dev",
    "@vitest/coverage-v8": "catalog:dev",
    "happy-dom": "catalog:dev",
    "@opentelemetry/context-async-hooks": "catalog:test"
  }
}
```

**`package.json`** — add scripts:

```json
{
  "scripts": {
    "test": "vitest",
    "test:run": "vitest run",
    "test:coverage": "vitest run --coverage"
  }
}
```

#### 1.2 Create vitest config

**`vitest.config.ts`**:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: [
            'server/**/*.test.ts',
            'tests/server/**/*.test.ts',
          ],
        },
      },
      {
        test: {
          name: 'client',
          environment: 'happy-dom',
          include: [
            'app/**/*.test.ts',
            'tests/client/**/*.test.ts',
          ],
        },
      },
    ],
  },
})
```

#### 1.3 Create shared test helpers

**`tests/helpers/otel.ts`** — reusable setup modeled on `nuxt-opentelemetry/test/instrumentation.spec.ts`:

```ts
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base'
import { context } from '@opentelemetry/api'
import { AsyncHooksContextManager } from '@opentelemetry/context-async-hooks'
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'

export function createTestOTelSetup() {
  const exporter = new InMemorySpanExporter()
  const processor = new SimpleSpanProcessor(exporter)
  const provider = new NodeTracerProvider({
    spanProcessors: [processor],
  })
  const contextManager = new AsyncHooksContextManager()

  return {
    exporter,
    processor,
    provider,
    contextManager,
    enable() {
      provider.register({ contextManager })
    },
    async disable() {
      context.disable()
      await processor.forceFlush()
      exporter.reset()
      await provider.shutdown()
    },
    getSpans(): ReadableSpan[] {
      return exporter.getFinishedSpans()
    },
  }
}

/** Validate parent-child span relationship */
export function assertParentChild(parent: ReadableSpan, child: ReadableSpan) {
  expect(child.parentSpanId).toBe(parent.spanContext().spanId)
  expect(child.spanContext().traceId).toBe(parent.spanContext().traceId)
}
```

#### 1.4 Update ESLint config

Add test file patterns to the ESLint config so `vitest` globals (`describe`, `it`, `expect`) are recognized, or rely on explicit imports from `vitest`.

#### 1.5 Extract `shouldIgnore` to a separate utility

Move `shouldIgnore()` from `server/plugins/otel.ts` (lines 25-31) to `server/utils/shouldIgnore.ts` so it can be unit-tested without loading the plugin.

**`server/utils/shouldIgnore.ts`**:

```ts
const IGNORED_PREFIXES = ['/_nuxt', '/_fonts', '/__nuxt_vite_node__', '/api/__otel']
const IGNORED_EXACT = ['/favicon.ico']

export function shouldIgnore(path: string): boolean {
  return IGNORED_PREFIXES.some(p => path.startsWith(p))
    || IGNORED_EXACT.includes(path)
}
```

---

### Phase 2: Server-Side Unit Tests (Node Env)

#### 2.1 `server/utils/withSpan.test.ts`

Test the server `withSpan` utility at `server/utils/withSpan.ts`.

| Test Case                      | What to Assert                                                                               |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| Sync success                   | Span created with correct name, `SpanStatusCode.OK`, span ended, return value passed through |
| Async success                  | Same as sync but with `Promise` return, span ends after resolution                           |
| Sync error                     | `SpanStatusCode.ERROR`, error message on span status, span ended, error re-thrown            |
| Async error (rejected promise) | Same as sync error but via `.catch` path                                                     |
| Attributes passed              | `span.attributes` contains provided attributes                                               |
| Attributes undefined           | No `setAttributes` call (no crash)                                                           |
| Error message truncation       | 250-char error message truncated to 200 chars on span status                                 |
| Non-Error thrown value         | Status message is `'Unknown error'` for thrown strings/objects                               |
| Null return value              | Takes sync path (duck-type check: `null != null` is false)                                   |
| Undefined return value         | Takes sync path                                                                              |
| Async void function            | Returns `Promise<undefined>` — takes async path correctly                                    |
| Parent-child nesting           | Nested `withSpan` calls produce parent-child spans via `context.active()`                    |
| Tracer name                    | Span's `instrumentationScope.name` matches the provided `tracerName`                         |

#### 2.2 `server/utils/shouldIgnore.test.ts`

| Test Case                 | What to Assert  |
| ------------------------- | --------------- |
| `/_nuxt/foo.js`           | Returns `true`  |
| `/_fonts/inter.woff2`     | Returns `true`  |
| `/__nuxt_vite_node__/bar` | Returns `true`  |
| `/api/__otel`             | Returns `true`  |
| `/favicon.ico`            | Returns `true`  |
| `/api/pokemon`            | Returns `false` |
| `/api/favorites`          | Returns `false` |
| `/`                       | Returns `false` |
| Empty string              | Returns `false` |

#### 2.3 `server/api/__otel.post.test.ts`

Test the OTLP proxy route at `server/api/__otel.post.ts`. This requires mocking h3 event utilities.

| Test Case               | What to Assert                                |
| ----------------------- | --------------------------------------------- |
| Empty body              | Throws 400 error                              |
| Oversized body (>512KB) | Throws 413 error                              |
| Valid body              | Returns `{ ok: true }`                        |
| Forward failure         | Silently caught, still returns `{ ok: true }` |

> **Note:** These tests call the handler function directly with a mocked h3 event. The `$fetch` call to the OTel endpoint should be mocked to avoid network dependency.

---

### Phase 3: Client-Side Unit Tests (Happy-DOM Env)

#### 3.1 `app/utils/tracing.test.ts`

Test the client `withSpan` at `app/utils/tracing.ts`. Same core scenarios as server but with API differences.

| Test Case                   | What to Assert                                                           |
| --------------------------- | ------------------------------------------------------------------------ |
| Sync success                | Span created, `SpanStatusCode.OK`, return value correct                  |
| Async success               | Span ends after promise resolution                                       |
| Sync error                  | Error recorded, re-thrown                                                |
| Async error                 | Error recorded via `.catch`, re-thrown                                   |
| **Span passed to callback** | `fn` receives the active `span` as argument (key difference from server) |
| Custom scope name           | `instrumentationScope.name` matches provided `scopeName`                 |
| Default scope name          | `instrumentationScope.name` is `'pokedex-app'`                           |
| Attributes                  | Applied to span correctly                                                |
| Error message truncation    | Truncated to 200 chars                                                   |
| Nesting                     | Parent-child relationship via `startActiveSpan`                          |

#### 3.2 `getTracer` tests (in same file)

| Test Case     | What to Assert                            |
| ------------- | ----------------------------------------- |
| Default scope | Returns tracer with scope `'pokedex-app'` |
| Custom scope  | Returns tracer with provided scope name   |

---

### Phase 4: Client Plugin & Router Tests (Happy-DOM Env)

#### 4.1 `tests/client/otel-plugin.test.ts`

Test `app/plugins/otel.client.ts`. Requires mocking `defineNuxtPlugin` and `useRuntimeConfig`.

| Test Case                       | What to Assert                                                 |
| ------------------------------- | -------------------------------------------------------------- |
| `otelEnabled: false`            | No provider registered, `trace.getTracer()` returns NoopTracer |
| `otelEnabled: true`             | Provider registered, tracer is functional                      |
| Fetch instrumentation exclusion | The `/api/__otel` regex correctly matches the proxy path       |

> **Scope limitation:** Full fetch/document-load instrumentation testing requires a real browser. Those tests are deferred to a future Playwright browser-mode phase.

#### 4.2 `tests/client/router-tracing.test.ts`

Test `app/plugins/router-tracing.client.ts`. Requires mocking `useRouter` to return a controllable router with `beforeEach`/`afterEach` hooks.

| Test Case             | What to Assert                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------ |
| Successful navigation | Span created with `route.from`, `route.to`, `route.name` attributes; status OK; span ended |
| Failed navigation     | Span has `SpanStatusCode.ERROR` with failure message                                       |
| Span cleanup          | `to.meta._otelSpan` is deleted after `afterEach`                                           |
| No span in afterEach  | Guard handles missing `_otelSpan` gracefully (returns early)                               |

---

### Phase 5: Server Integration Tests (Future / Optional)

These are higher-effort tests that validate the full pipeline. They can be added later using `nitro-test-utils/e2e` or `@nuxt/test-utils`.

#### 5.1 Full request tracing

- Start a real Nitro server from a test fixture
- Make HTTP requests with `$fetchRaw`
- Assert spans are created with correct HTTP semantic convention attributes
- Verify `beforeResponse` hook updates span name with matched route pattern

#### 5.2 W3C traceparent propagation

- Send request with `traceparent: 00-<traceId>-<spanId>-01` header
- Assert server span's `parentSpanId` matches the provided `spanId`
- Assert `traceId` is preserved across client → server boundary

#### 5.3 Metrics verification

- Use `InMemoryMetricExporter` + `TestMetricReader`
- Assert `http.server.request.count` increments
- Assert `http.server.request.duration` records non-negative value
- Assert `http.server.active_requests` returns to 0 after request completes

#### 5.4 Status code semantics

| Response Code | Expected Span Status                         |
| ------------- | -------------------------------------------- |
| 200           | `SpanStatusCode.OK`                          |
| 204           | `SpanStatusCode.OK`                          |
| 404           | `SpanStatusCode.OK` (4xx = OK per OTel spec) |
| 400           | `SpanStatusCode.OK`                          |
| 500           | `SpanStatusCode.ERROR`                       |
| 503           | `SpanStatusCode.ERROR`                       |

---

## Acceptance Criteria

### Phase 1 — Infrastructure

- [x] `vitest` and test deps added to pnpm catalog and package.json
- [x] `vitest.config.ts` created with server (node) and client (happy-dom) projects
- [x] `tests/helpers/otel.ts` shared helper created
- [x] `shouldIgnore` extracted to `server/utils/shouldIgnore.ts`
- [x] `pnpm test` runs and passes
- [x] ESLint passes with test files

### Phase 2 — Server Unit Tests

- [x] `server/utils/withSpan.test.ts` — all 13 test cases passing
- [x] `server/utils/shouldIgnore.test.ts` — all 11 test cases passing
- [ ] `server/api/__otel.post.test.ts` — all 4 test cases passing (deferred — requires h3 event mocking)

### Phase 3 — Client Unit Tests

- [x] `app/utils/tracing.test.ts` — all 13 test cases passing (including `getTracer`)

### Phase 4 — Client Plugin Tests

- [ ] `tests/client/otel-plugin.test.ts` — 3 test cases passing (deferred — requires mocking Nuxt plugin system + WebTracerProvider)
- [x] `tests/client/router-tracing.test.ts` — 4 test cases passing

### Quality Gates

- [x] `pnpm lint` passes (on changed files)
- [ ] `pnpm typecheck` passes
- [x] All tests pass in CI-equivalent run (`pnpm test:run`)

---

## Dependencies & Risks

| Risk                                                                                      | Mitigation                                                                                   |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Nuxt auto-imports (`defineEventHandler`, `useRuntimeConfig`) not available in vitest      | Import directly from `h3` for unit tests; mock `useRuntimeConfig`                            |
| OTel global state pollution between tests                                                 | `provider.shutdown()` + `exporter.reset()` + `context.disable()` in `afterEach`              |
| `AsyncHooksContextManager` needed for server span nesting                                 | Added as explicit test dependency                                                            |
| Happy-dom missing browser APIs for fetch/document-load instrumentation                    | Defer those tests to Phase 5 with real browser mode                                          |
| `import.meta.dev` controls `SimpleSpanProcessor` vs `BatchSpanProcessor` in client plugin | Test the branch vitest runs under (likely `dev=true`); document the other branch as untested |

---

## File Changes Summary

### New Files

| File                                  | Purpose                                                 |
| ------------------------------------- | ------------------------------------------------------- |
| `vitest.config.ts`                    | Vitest workspace with server + client projects          |
| `tests/helpers/otel.ts`               | Shared `InMemorySpanExporter` setup + assertion helpers |
| `server/utils/shouldIgnore.ts`        | Extracted path filter (from plugin)                     |
| `server/utils/shouldIgnore.test.ts`   | Unit tests for path filtering                           |
| `server/utils/withSpan.test.ts`       | Unit tests for server withSpan                          |
| `server/api/__otel.post.test.ts`      | Unit tests for OTLP proxy route                         |
| `app/utils/tracing.test.ts`           | Unit tests for client withSpan + getTracer              |
| `tests/client/otel-plugin.test.ts`    | Client OTel plugin registration tests                   |
| `tests/client/router-tracing.test.ts` | Router tracing plugin tests                             |

### Modified Files

| File                     | Change                                                           |
| ------------------------ | ---------------------------------------------------------------- |
| `pnpm-workspace.yaml`    | Add vitest, happy-dom, coverage, context-async-hooks to catalogs |
| `package.json`           | Add test devDependencies + test scripts                          |
| `server/plugins/otel.ts` | Import `shouldIgnore` from extracted utility                     |
| `eslint.config.js`       | Possibly add test file handling                                  |

---

## References & Research

### Internal References

- `server/utils/withSpan.ts` — server span wrapper (51 lines)
- `app/utils/tracing.ts` — client span wrapper + getTracer (51 lines)
- `server/plugins/otel.ts` — server OTel plugin with providers, hooks, metrics (251 lines)
- `app/plugins/otel.client.ts` — client OTel plugin (56 lines)
- `app/plugins/router-tracing.client.ts` — Vue Router span creation (33 lines)
- `server/api/__otel.post.ts` — OTLP proxy route (31 lines)
- `nuxt-opentelemetry/test/instrumentation.spec.ts` — reference test patterns (495 lines)
- `nuxt-opentelemetry/vitest.config.ts` — reference vitest config (28 lines)
- `docs/solutions/best-practices/server-side-otel-instrumentation-nitro-nuxt.md` — span parenting, status code semantics

### Patterns Borrowed from `@scayle/nuxt-opentelemetry`

- `InMemorySpanExporter` + `SimpleSpanProcessor` for real span capture
- `AsyncHooksContextManager` for proper async context in Node tests
- `getImportantSpans()` / `validateSpans()` helper pattern
- `beforeEach` enable / `afterEach` disable + flush + reset lifecycle
- 60s timeouts for CI stability (integration tests only)
