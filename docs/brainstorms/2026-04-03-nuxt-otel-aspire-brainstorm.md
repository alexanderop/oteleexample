# Nuxt + OpenTelemetry + Aspire Pokemon App

**Date:** 2026-04-03
**Status:** Brainstorm complete

## What We're Building

An example Nuxt 4 app that showcases how OpenTelemetry works with .NET Aspire for local development observability. The app is a Pokemon Pokedex where users can browse Pokemon (via the PokeAPI) and save favorites to a local SQLite database.

The primary goal is **demonstrating OTel + Aspire**, not building a polished Pokemon app. The Pokemon features serve as realistic workload that generates interesting traces, spans, and metrics.

### Core Features

1. **Pokemon browsing** — List Pokemon from PokeAPI, view details
2. **Favorites/Pokedex** — Save/remove favorite Pokemon to SQLite via Drizzle ORM
3. **Nitro API wrapper** — Server routes that proxy PokeAPI calls and manage favorites
4. **Full OTel instrumentation** — Custom spans for Vue components, route navigation, Nitro API calls, SQLite/Drizzle queries, plus HTTP auto-instrumentation
5. **Aspire Dashboard** — Standalone Docker container receiving OTLP exports for local dev debugging

## Why This Approach

### Architecture: Nuxt Plugin + Composables

Chosen over a full Nuxt module (over-engineered for an example) and separate client/server setup (misses the SSR story).

**Key reasons:**

- **Reusable** — composables like `useTracing()` and `useSpan()` can be copied into other projects
- **Idiomatic** — follows Nuxt plugin patterns, works naturally with Vue's composition API
- **SSR-aware** — demonstrates how tracing works across Nuxt's server/client boundary
- **Right complexity** — enough structure to be useful, not so much that it obscures the OTel concepts

### Aspire: Standalone Dashboard via Docker

No .NET Aspire AppHost project needed. The Aspire Dashboard runs as a standalone Docker container that receives OTLP data. This avoids requiring .NET SDK installation and keeps the focus on the JavaScript/Node.js side.

## Key Decisions

| Decision          | Choice                      | Rationale                                               |
| ----------------- | --------------------------- | ------------------------------------------------------- |
| Primary goal      | OTel+Aspire showcase        | Pokemon app is the demo vehicle                         |
| UI complexity     | Minimal functional          | Simple list, detail view, favorite button               |
| OTel depth        | Full custom instrumentation | Vue lifecycle, routes, API calls, DB queries            |
| Aspire setup      | Standalone OTLP Docker      | No .NET SDK dependency                                  |
| SQLite ORM        | Drizzle ORM                 | Type-safe, popular in Nuxt ecosystem                    |
| OTel architecture | Nuxt Plugin + Composables   | Reusable, idiomatic, SSR-aware                          |
| Reusability       | Yes — composables pattern   | Others can copy `useTracing()` etc. into their projects |

## Scope

### In Scope

- Nuxt plugin initializing OTel SDK (client + server)
- Vue composables: `useTracing()`, `useSpan()` for component/route tracing
- Nitro server middleware for automatic API route tracing
- Drizzle ORM with SQLite + query span instrumentation
- Nitro API routes: list Pokemon, get details, CRUD favorites
- Simple Vue pages: Pokemon list, detail, favorites/Pokedex
- Docker Compose with Aspire Dashboard container
- OTLP exporter configuration pointing to Aspire

### Out of Scope

- Production deployment / cloud Aspire
- Authentication / multi-user
- Full Nuxt module packaging
- Fancy UI / animations
- Metrics and logs (traces first, can add later)
- Testing

## Open Questions

_None — all questions resolved during brainstorming._

## Technical Notes

- **OTel packages needed:** `@opentelemetry/sdk-node`, `@opentelemetry/sdk-trace-web`, `@opentelemetry/exporter-trace-otlp-http`, `@opentelemetry/instrumentation-http`, `@opentelemetry/instrumentation-fetch`, plus resource/semantic-conventions
- **Aspire Dashboard Docker image:** `mcr.microsoft.com/dotnet/aspire-dashboard`
- **PokeAPI base:** `https://pokeapi.co/api/v2/`
- **Drizzle + SQLite:** `drizzle-orm` + `better-sqlite3` driver
