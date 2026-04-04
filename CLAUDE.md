# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Nuxt 4 Pokedex app (based on Vitesse template) with full OpenTelemetry observability — traces, metrics, and logs on both server and client, exported to an Aspire Dashboard via OTLP.

## Commands

- `pnpm dev` — start Nuxt dev server
- `pnpm dev:full` — start Aspire Dashboard (Docker) + Nuxt dev server
- `pnpm build` — production build
- `pnpm lint` — ESLint (antfu config + Nuxt + UnoCSS)
- `pnpm typecheck` — `nuxt typecheck` (vue-tsc)
- `pnpm db:push` — push Drizzle schema to SQLite
- `pnpm db:generate` — generate Drizzle migrations
- `pnpm aspire:up` / `pnpm aspire:down` — manage Aspire Dashboard container

## Architecture

### Nuxt 4 with compatibility mode

Uses `future.compatibilityVersion: 4` — the `app/` directory is the client source root (not `src/`). Server code lives in `server/`.

### OpenTelemetry: dual client/server instrumentation

**Server** (`server/plugins/otel.ts`): Nitro plugin that registers `NodeTracerProvider`, `LoggerProvider`, and `MeterProvider`. Hooks into Nitro's `request`/`afterResponse`/`error` lifecycle. Extracts W3C `traceparent` from incoming headers to link server spans as children of client fetch spans.

**Client** (`app/plugins/otel.client.ts`): Registers `WebTracerProvider` with `StackContextManager` (no Zone.js). Auto-instruments `fetch` and document load. Exports traces to `/api/__otel` proxy to avoid CORS.

**OTLP proxy** (`server/api/__otel.post.ts`): Forwards client trace payloads to the Aspire backend. Fire-and-forget — Aspire being down doesn't affect the app.

**Router tracing** (`app/plugins/router-tracing.client.ts`): Creates spans for Vue Router navigations.

**Shared `withSpan` utility**: Two variants exist — `server/utils/withSpan.ts` (accepts `parentCtx` for nesting under request spans) and `app/utils/tracing.ts` (client-side, exposes span to callback). Both handle sync and async functions via duck-type thenable check.

### Distributed tracing flow

Client fetch spans inject `traceparent` header (W3C propagator, default) -> server extracts context via `propagation.extract()` -> server spans nest as children -> full client-to-server trace in Aspire Dashboard at `http://localhost:18888`.

### Database

SQLite via better-sqlite3 + Drizzle ORM. DB file at `data/pokedex.db`. Schema in `server/database/schema.ts`. Single table: `favorites`.

### Key conventions

- Dependencies use pnpm catalog (`pnpm-workspace.yaml`) — version ranges defined there, `package.json` uses `catalog:` references
- `shamefullyHoist: true` in pnpm config
- ESLint uses `@antfu/eslint-config` with UnoCSS and formatter plugins
- Runtime config: `otelEndpoint` (server-only, default `http://localhost:4318`), `public.otelEnabled` (client toggle)
- OTel service names: `pokedex-server` (server), `pokedex-client` (client), `pokedex-router` (navigation), `pokedex-app` (client utils)
