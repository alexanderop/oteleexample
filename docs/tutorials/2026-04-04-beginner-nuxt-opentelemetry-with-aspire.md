---
title: "Beginner tutorial: add OpenTelemetry to a Nuxt project with Aspire"
description: "A step-by-step beginner guide to traces, metrics, logs, and local observability in Nuxt using OpenTelemetry and the Aspire Dashboard."
category: tutorial
tags:
  - nuxt
  - opentelemetry
  - observability
  - aspire
  - traces
  - metrics
  - logs
date: 2026-04-04
---

# Beginner Tutorial: Add OpenTelemetry to a Nuxt Project with Aspire

This tutorial uses the setup from this repository to show how to add OpenTelemetry to a Nuxt project in a way that is simple enough for beginners but still close to a real application.

We will start with the basics:

- what OpenTelemetry is
- what traces, metrics, and logs are
- what the Aspire Dashboard is
- how to wire all of that into a Nuxt app

At the end, you will have a Nuxt app that can:

- create browser traces
- create server traces
- record metrics
- emit logs
- send everything to a local dashboard

For local development we will use the Aspire Dashboard because it is fast to start, easy to inspect, and great for learning. In production, the same OpenTelemetry instrumentation can send data somewhere else, for example Grafana, because OpenTelemetry is vendor-neutral and OTLP works across many backends.

## 1. What OpenTelemetry actually is

OpenTelemetry, usually shortened to OTel, is an open standard and toolkit for observability.

The important part for beginners is this:

- OpenTelemetry is how your app creates telemetry data.
- OTLP is the protocol used to send that telemetry data somewhere.
- A dashboard or backend is where you view and store that data.

So OpenTelemetry is not the dashboard itself. It is the instrumentation layer.

You instrument your app once, then export the data to a backend of your choice.

That matters because you do not want to rewrite your application every time your observability tooling changes.

## 2. What traces, metrics, and logs are

These three signals are the core of observability.

### Traces

A trace shows the journey of one request or action through your system.

Each step inside that journey is called a span.

For example, if a user clicks "Add to team" in a Nuxt app, a trace might include:

1. a browser span for the click action
2. a browser `fetch` span for the API call
3. a server span for the API route
4. a database span for inserting data
5. a span for an external API call

Traces answer questions like:

- Why was this request slow?
- Which step failed?
- Did the browser call connect to the server route I expected?

### Metrics

Metrics are numeric measurements collected over time.

Examples:

- total request count
- request duration
- number of active requests
- number of failed mutations
- team size changes

Metrics answer questions like:

- How many requests are we serving?
- Is latency trending up?
- How often does this action fail?

Traces are about one specific flow. Metrics are about patterns over time.

### Logs

Logs are timestamped records of events.

Examples:

- "Fetched 20 pokemon from PokeAPI"
- "Team member added: pikachu"
- "PokeAPI fetch failed"

Logs answer questions like:

- What happened?
- What values were involved?
- What error message did we get?

Good logs are structured. That means you attach attributes like `pokemon.id`, `team.slot`, or `error.type` instead of writing one long string and hoping you can parse it later.

## 3. What Aspire is and why it is useful locally

The Aspire Dashboard is a local observability dashboard that can receive OpenTelemetry data.

Why it is good for a beginner tutorial:

- it starts quickly in Docker
- it accepts OTLP input
- it shows traces, metrics, and logs in one place
- you get fast feedback while developing

That makes it ideal for learning because you can change code, reload the page, and immediately see whether your telemetry is arriving.

This repository runs Aspire locally with Docker and exposes:

- `http://localhost:18888` for the dashboard UI
- `http://localhost:4318` for OTLP over HTTP

In production, you usually swap the local dashboard for a real backend. Grafana is one common option. The key point is that your app instrumentation does not need to fundamentally change just because the destination changes.

## 4. What we are building in this Nuxt project

This repository already contains a full working example.

The final setup has these pieces:

1. a client plugin that creates browser traces
2. a server plugin that creates server traces, logs, and metrics
3. a small server proxy for browser OTLP exports
4. helper utilities for custom spans, logs, and metrics
5. a local Aspire Dashboard to visualize everything

That is a good architecture for Nuxt because browser code and server code have different constraints.

Most importantly:

- browser telemetry should not talk to every backend directly
- browser exports often need a proxy to avoid CORS issues
- server code can usually export directly to the OTLP endpoint

## 5. Install the packages

Start by adding the OpenTelemetry packages you need.

This project uses these packages:

```bash
pnpm add @opentelemetry/api @opentelemetry/api-logs @opentelemetry/resources @opentelemetry/semantic-conventions
pnpm add @opentelemetry/instrumentation @opentelemetry/instrumentation-document-load @opentelemetry/instrumentation-fetch
pnpm add @opentelemetry/sdk-trace-base @opentelemetry/sdk-trace-web @opentelemetry/sdk-trace-node
pnpm add @opentelemetry/sdk-metrics @opentelemetry/sdk-logs
pnpm add @opentelemetry/exporter-trace-otlp-proto @opentelemetry/exporter-metrics-otlp-proto @opentelemetry/exporter-logs-otlp-proto
```

Why these are split up:

- `api` is the common interface used everywhere
- `sdk-trace-web` is for the browser
- `sdk-trace-node` is for the server
- `sdk-metrics` and `sdk-logs` handle metrics and logs
- exporter packages send data out using OTLP

This repo uses the `-otlp-proto` exporters because the Aspire Dashboard expects OTLP protobuf, not JSON.

## 6. Add runtime configuration to Nuxt

You need a place to configure whether telemetry is enabled and where the server should export it.

In this project, that is done in `nuxt.config.ts`:

```ts
runtimeConfig: {
  otelEndpoint: 'http://localhost:4318',
  public: {
    otelEnabled: true,
    appVersion: appVersion || '0.0.0',
  },
}
```

This gives us:

- `otelEndpoint` for server-side exporting
- `public.otelEnabled` to toggle client tracing
- `public.appVersion` so telemetry includes the app version

Those resource attributes become useful later when you want to filter data by service name, version, or environment.

## 7. Start Aspire locally

This repository ships with a simple Docker Compose setup:

```yaml
services:
  aspire-dashboard:
    image: mcr.microsoft.com/dotnet/aspire-dashboard:9.0
    ports:
      - '127.0.0.1:18888:18888'
      - '127.0.0.1:4317:18889'
      - '127.0.0.1:4318:18889'
    environment:
      - DOTNET_DASHBOARD_UNSECURED_ALLOW_ANONYMOUS=true
```

Run it with:

```bash
pnpm aspire:up
```

Or start the dashboard and the Nuxt app together with:

```bash
pnpm dev:full
```

Then open:

```txt
http://localhost:18888
```

Use this only for local development. The dashboard can show sensitive telemetry and should not be exposed carelessly.

## 8. Add client-side tracing in Nuxt

The browser is where user actions begin, so this is a good place to start.

In this repo, the client plugin is `app/plugins/otel.client.ts`.

It does three important things:

1. creates a web tracer provider
2. registers automatic instrumentation for page load and `fetch`
3. exports traces through a local Nuxt API proxy

Here is the important shape of that plugin:

```ts
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'
import { registerInstrumentations } from '@opentelemetry/instrumentation'
import { DocumentLoadInstrumentation } from '@opentelemetry/instrumentation-document-load'
import { FetchInstrumentation } from '@opentelemetry/instrumentation-fetch'
import { resourceFromAttributes } from '@opentelemetry/resources'
import { BatchSpanProcessor, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { StackContextManager, WebTracerProvider } from '@opentelemetry/sdk-trace-web'

export default defineNuxtPlugin({
  name: 'otel',
  enforce: 'pre',
  setup() {
    const config = useRuntimeConfig()
    if (!config.public.otelEnabled)
      return

    const exporter = new OTLPTraceExporter({ url: '/api/__otel' })

    const provider = new WebTracerProvider({
      resource: resourceFromAttributes({
        'service.name': 'pokedex-client',
        'service.version': config.public.appVersion,
        'deployment.environment': import.meta.dev ? 'development' : 'production',
      }),
      spanProcessors: [
        import.meta.dev
          ? new SimpleSpanProcessor(exporter)
          : new BatchSpanProcessor(exporter),
      ],
    })

    provider.register({ contextManager: new StackContextManager() })

    registerInstrumentations({
      tracerProvider: provider,
      instrumentations: [
        new FetchInstrumentation({
          ignoreUrls: [/\/api\/__otel/],
          clearTimingResources: true,
        }),
        new DocumentLoadInstrumentation(),
      ],
    })
  },
})
```

Why this matters:

- `DocumentLoadInstrumentation` gives you page-load traces
- `FetchInstrumentation` traces browser API calls
- `enforce: 'pre'` makes sure tracing starts before most app code runs
- `StackContextManager` avoids pulling in Zone.js

At this point, opening a page and making a fetch request already produces browser traces.

## 9. Add a browser OTLP proxy

Why do we need a proxy?

Because browser telemetry often runs into CORS and backend exposure issues. It is simpler and safer to send browser traces to your Nuxt server first, then let the server forward them.

This repo does that with `server/api/__otel.post.ts`:

```ts
export default defineEventHandler(async (event) => {
  assertMethod(event, 'POST')

  const body = await readRawBody(event)
  if (!body)
    throw createError({ statusCode: 400, statusMessage: 'Empty body' })

  const endpoint = useRuntimeConfig().otelEndpoint || 'http://localhost:4318'

  $fetch(`${endpoint}/v1/traces`, {
    method: 'POST',
    headers: {
      'Content-Type': getHeader(event, 'content-type') || 'application/json',
    },
    body,
    timeout: 3000,
  }).catch(() => {
    getAppMetrics().otelProxyErrors.add(1)
  })

  return { ok: true }
})
```

This route is intentionally simple:

- the browser posts trace payloads to `/api/__otel`
- Nuxt forwards them to the OTLP endpoint
- failures are best-effort and recorded as a metric

That keeps client telemetry from breaking the UI.

## 10. Add server-side traces, logs, and metrics

The main server setup in this repo lives in `server/plugins/otel.ts`.

This plugin creates:

- a `NodeTracerProvider` for traces
- a `LoggerProvider` for logs
- a `MeterProvider` for metrics

It also wraps request handling so spans are active while route handlers run.

Here is the simplified structure:

```ts
const traceExporter = new OTLPTraceExporter({ url: `${endpoint}/v1/traces` })
const provider = new NodeTracerProvider({ resource, spanProcessors: [...] })
provider.register()

const loggerProvider = new LoggerProvider({
  resource,
  processors: [new SimpleLogRecordProcessor(new OTLPLogExporter({ url: `${endpoint}/v1/logs` }))],
})

const meterProvider = new MeterProvider({
  resource,
  readers: [
    new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: `${endpoint}/v1/metrics` }),
      exportIntervalMillis: 5000,
    }),
  ],
})
```

Then the plugin creates a few HTTP metrics:

```ts
const httpRequestCounter = meter.createCounter('http.server.request.count')
const httpRequestDuration = meter.createHistogram('http.server.request.duration', { unit: 's' })
const httpActiveRequests = meter.createUpDownCounter('http.server.active_requests')
```

And it wraps request execution with spans so each route call appears in the trace view.

This project also extracts incoming `traceparent` headers from the browser request. That is what links a browser `fetch` span to the matching server request span and gives you an end-to-end trace.

That is the moment where OpenTelemetry starts feeling powerful: one user action becomes one connected trace instead of isolated logs.

## 11. Add a small helper for custom spans

Automatic instrumentation is helpful, but you also want spans around business logic.

This repo has two helpers:

- `app/utils/tracing.ts` for client code
- `server/utils/withSpan.ts` for server code

The idea is simple: wrap a function in a span, set attributes, mark errors, end the span.

Example from the client side:

```ts
return await withSpan('team.addPokemon', async (span) => {
  span.setAttribute('pokemon.id', pokemonId)

  const result = await $fetch('/api/team', {
    method: 'POST',
    body: { pokemonId },
  })

  span.setAttribute('team.size', result.members.length)
  return result
})
```

Example from the server side:

```ts
return withSpan('pokeapi', 'pokeapi.list', async () => {
  const response = await $fetch(`https://pokeapi.co/api/v2/pokemon?...`)
  return response
}, { 'pokemon.page': page, 'pokemon.limit': limit })
```

When to add manual spans:

- around database work
- around external API calls
- around important domain logic
- around expensive computations

Do not create spans for every tiny line of code. Use them around meaningful units of work.

## 12. Add logs

Logs are easiest when you expose a tiny wrapper utility.

This repo uses `server/utils/otelLogger.ts`:

```ts
export function logInfo(body: string, attributes?: Attributes) {
  getOtelLogger().emit({
    context: context.active(),
    severityNumber: SeverityNumber.INFO,
    body,
    attributes,
  })
}
```

Then route handlers can emit structured logs like this:

```ts
logInfo(`Fetched ${results.length} pokemon from PokeAPI (page ${page})`, {
  'pokemon.page': page,
  'pokemon.count': results.length,
})
```

And on error:

```ts
logError('PokeAPI fetch failed for team add', {
  'pokemon.id': pokemonId,
  'error': String(e),
})
```

Because the logger uses the active context, logs can line up with the request span that triggered them.

That correlation is the difference between "there was an error" and "this exact request failed in this exact part of the trace."

## 13. Add metrics

Metrics are best added in places where counts and durations matter.

This repo creates app-specific instruments in `server/utils/appMetrics.ts`:

```ts
const meter = getOtelMeter()

return {
  pokeapiCallCount: meter.createCounter('pokeapi.request.count'),
  pokeapiDuration: meter.createHistogram('pokeapi.request.duration', { unit: 's' }),
  teamMutationErrors: meter.createCounter('team.mutation.errors'),
  teamMemberCount: meter.createUpDownCounter('team.member.count'),
}
```

Then the code records values where the event happens:

```ts
pokeapiCallCount.add(1, { 'pokeapi.endpoint': 'list' })
pokeapiDuration.record(duration, { 'pokeapi.endpoint': 'list' })
teamMutationErrors.add(1, { reason: 'duplicate' })
```

This is a good beginner mental model:

- use a counter for "how many times did this happen"
- use a histogram for "how long did this take"
- use an up-down counter for "what increased or decreased"

## 14. Add route navigation traces on the client

Nuxt applications do more than API calls. Route navigation is often important too.

This project adds router tracing in `app/plugins/router-tracing.client.ts`:

```ts
router.beforeEach((to, from) => {
  const span = tracer.startSpan('navigation', {
    attributes: {
      'route.from': from.fullPath,
      'route.to': to.fullPath,
      'route.name': String(to.name ?? ''),
    },
  }, context.active())

  to.meta._otelSpan = span
})

router.afterEach((to, _from, failure) => {
  const span = to.meta._otelSpan
  if (!span)
    return

  span.setStatus({ code: failure ? SpanStatusCode.ERROR : SpanStatusCode.OK })
  span.end()
})
```

This gives you visibility into client-side navigation, not just network calls.

## 15. Run the app and generate telemetry

Start everything:

```bash
pnpm dev:full
```

Then generate activity in the app:

1. open the home page
2. navigate between routes
3. open the pokedex page
4. fetch pokemon data
5. add a pokemon to the team
6. remove one again

Now open the Aspire Dashboard and look for:

- traces for page load, fetch, and route handlers
- logs for pokemon fetches and team mutations
- metrics for request counts, durations, and error counters

If you do not see anything, check these first:

1. Is Aspire running on port `4318`?
2. Is `public.otelEnabled` set to `true`?
3. Is the browser posting to `/api/__otel`?
4. Is the server exporting to `/v1/traces`, `/v1/metrics`, and `/v1/logs`?

## 16. How the pieces connect

The data flow in this project looks like this:

```txt
Browser action
  -> client span
  -> browser fetch span
  -> traceparent header
  -> Nuxt server request span
  -> child spans for DB/API work
  -> logs and metrics emitted on server
  -> OTLP export to Aspire
```

That is the core OpenTelemetry model in practice:

- traces connect a single story
- metrics summarize behavior over time
- logs capture detailed events

You want all three because each one answers a different class of question.

## 17. Why this setup is a good beginner starting point

There are more advanced options than this.

For example, later you might add:

- an OpenTelemetry Collector
- sampling strategies
- resource detectors
- service-to-service propagation across multiple apps
- alerting and retention in a production backend

But for learning, that is too much at once.

This repo starts with a simpler shape:

- direct OTLP export from the server
- a tiny OTLP proxy for the browser
- a local dashboard for instant feedback
- manual spans only where they add value

That is enough to understand the moving parts without hiding everything behind too much infrastructure.

## 18. What changes in production

The main idea does not change. You still instrument your app with OpenTelemetry.

What usually changes is the destination.

Instead of sending to a local Aspire Dashboard, production teams often send telemetry to something like Grafana or another OTLP-compatible backend.

So the production story is usually:

1. keep the OTel instrumentation in the app
2. change exporter endpoints or route through a collector
3. use a production backend for storage, dashboards, alerting, and retention

That is one of the biggest reasons OpenTelemetry is valuable. It lets you avoid coupling your app code to a single vendor.

## 19. Final takeaway

If you are new to observability, remember this:

- traces show one request from start to finish
- metrics show trends over time
- logs show the event details
- OpenTelemetry is how you produce that data
- Aspire is a convenient local place to inspect it while learning

This Nuxt project demonstrates a practical first setup:

- client tracing for page loads, fetches, and route navigation
- server tracing for requests and internal work
- structured logging on the server
- metrics for HTTP, external APIs, and domain actions
- local visualization with Aspire

That is already enough to debug latency, understand failures, and see how user actions flow through a real application.

## 20. Files to study in this repository

If you want to compare this tutorial to the working implementation, start here:

- `app/plugins/otel.client.ts`
- `app/plugins/router-tracing.client.ts`
- `app/utils/tracing.ts`
- `server/plugins/otel.ts`
- `server/api/__otel.post.ts`
- `server/utils/otelLogger.ts`
- `server/utils/otelMeter.ts`
- `server/utils/appMetrics.ts`

Those files contain the full version of the setup explained above.
