# Nuxt Pokedex with OpenTelemetry

A Nuxt 4 Pokedex app with full OpenTelemetry observability — traces, metrics, and logs on both client and server, visualized in the [Aspire Dashboard](https://learn.microsoft.com/en-us/dotnet/aspire/fundamentals/dashboard/overview).

Built on the [Vitesse Nuxt](https://github.com/antfu/vitesse-nuxt) template.

## Prerequisites

- [Node.js](https://nodejs.org/) 20+
- [pnpm](https://pnpm.io/) 10+
- [Docker](https://www.docker.com/) (for the Aspire Dashboard)

## Quick Start

```bash
# Install dependencies
pnpm install

# Start Aspire Dashboard + Nuxt dev server
pnpm dev:full

# Or start them separately:
pnpm aspire:up    # Start Aspire Dashboard (Docker)
pnpm dev          # Start Nuxt dev server
```

- **App**: http://localhost:3000
- **Aspire Dashboard** (traces, metrics, logs): http://localhost:18888

## Database Setup

The app uses SQLite via Drizzle ORM. Push the schema to create the database:

```bash
pnpm db:push
```

The database file is created at `data/pokedex.db`.

## Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Start Nuxt dev server |
| `pnpm dev:full` | Start Aspire Dashboard + Nuxt dev server |
| `pnpm build` | Production build |
| `pnpm start` | Run production build |
| `pnpm lint` | Run ESLint |
| `pnpm typecheck` | Run type checking (vue-tsc) |
| `pnpm test` | Run tests (vitest, watch mode) |
| `pnpm test:run` | Run tests once |
| `pnpm db:push` | Push Drizzle schema to SQLite |
| `pnpm db:generate` | Generate Drizzle migrations |
| `pnpm db:studio` | Open Drizzle Studio |
| `pnpm aspire:up` | Start Aspire Dashboard container |
| `pnpm aspire:down` | Stop Aspire Dashboard container |

## How OpenTelemetry Works

This project demonstrates end-to-end distributed tracing across client and server:

```
Browser (client spans)
  │
  ├─ fetch with traceparent header ──► Nuxt Server (server spans)
  │                                      │
  └─ traces via /api/__otel proxy ──►  Aspire Dashboard ◄── server traces via OTLP
```

### Server-side (`server/plugins/otel.ts`)

A Nitro plugin registers `NodeTracerProvider`, `LoggerProvider`, and `MeterProvider`. It hooks into Nitro's request lifecycle and extracts the W3C `traceparent` header from incoming requests to link server spans as children of client fetch spans.

### Client-side (`app/plugins/otel.client.ts`)

Registers `WebTracerProvider` with auto-instrumentation for `fetch` and document load. Traces are exported to `/api/__otel`, a server proxy that forwards them to Aspire (avoiding CORS issues).

### Router tracing (`app/plugins/router-tracing.client.ts`)

Automatically creates spans for Vue Router navigations.

### Distributed tracing

Client fetch spans inject a `traceparent` header → the server extracts that context → server spans nest as children → you get a full end-to-end trace in the Aspire Dashboard.

## Configuration

OpenTelemetry can be configured via Nuxt runtime config:

| Variable | Scope | Default | Description |
|---|---|---|---|
| `otelEndpoint` | Server | `http://localhost:4318` | OTLP HTTP endpoint |
| `public.otelEnabled` | Client | `true` | Enable/disable client-side tracing |

Set via environment variables (`NUXT_OTEL_ENDPOINT`, `NUXT_PUBLIC_OTEL_ENABLED`) or in `nuxt.config.ts`.

## Tech Stack

- **Framework**: [Nuxt 4](https://nuxt.com/) (compatibility mode)
- **Styling**: [UnoCSS](https://unocss.dev/)
- **State**: [Pinia](https://pinia.vuejs.org/)
- **Database**: SQLite + [Drizzle ORM](https://orm.drizzle.team/)
- **Observability**: [OpenTelemetry](https://opentelemetry.io/) + [Aspire Dashboard](https://learn.microsoft.com/en-us/dotnet/aspire/fundamentals/dashboard/overview)
- **Testing**: [Vitest](https://vitest.dev/)
- **Linting**: [@antfu/eslint-config](https://github.com/antfu/eslint-config)
