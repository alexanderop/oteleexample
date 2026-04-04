---
title: Aspire Dashboard not displaying traces or logs due to OTLP encoding mismatch
date: 2026-04-03
category: integration-issues
tags:
  - opentelemetry
  - aspire
  - otlp
  - protobuf
  - telemetry
severity: high
component:
  - server/plugins/otel.ts
  - docker-compose.yml
  - package.json
  - pnpm-workspace.yaml
symptom: Aspire Dashboard shows no traces or structured logs despite app sending telemetry
root_cause: OTLP/HTTP exporters default to JSON encoding but Aspire requires application/x-protobuf
tech_stack:
  - OpenTelemetry
  - Aspire Dashboard
  - Nuxt
  - Nitro
  - Docker Compose
  - OTLP
---

# Aspire Dashboard Not Displaying Traces or Logs

## Symptom

After starting the Aspire Dashboard (`docker compose up -d`) and the Nuxt app (`pnpm dev`), both http://localhost:18888/traces and http://localhost:18888/structuredlogs show no data. The app runs normally, no errors appear in application logs, but telemetry silently disappears.

## Investigation Steps

1. **Confirmed Aspire container was running** with correct port mappings:
   - `18888` -> Dashboard UI
   - `4317` -> OTLP gRPC (mapped to container port 18889)
   - `4318` -> OTLP HTTP (mapped to container port 18890)

2. **Checked docker logs** - Verified OTLP/HTTP endpoint was listening on port 18890:

   ```bash
   docker logs aspire-dashboard 2>&1 | tail -20
   # Output: "OTLP/HTTP listening on: http://[::]:18890"
   ```

3. **Tested connectivity with curl**:

   ```bash
   # GET request
   curl -s -o /dev/null -w "%{http_code}" http://localhost:4318/v1/traces
   # Result: 403

   # POST with JSON (what -otlp-http sends)
   curl -s -X POST -H "Content-Type: application/json" -d '{}' http://localhost:4318/v1/traces -w "\nHTTP %{http_code}\n"
   # Result: HTTP 415 (Unsupported Media Type)

   # POST with protobuf (what -otlp-proto sends)
   curl -s -X POST -H "Content-Type: application/x-protobuf" -d '' http://localhost:4318/v1/traces -w "\nHTTP %{http_code}\n"
   # Result: HTTP 200
   ```

4. **Root cause identified**: Aspire rejects JSON encoding with HTTP 415, accepts protobuf with HTTP 200.

## Root Cause

The Aspire Dashboard's OTLP/HTTP endpoint only accepts Protocol Buffers (protobuf) binary encoding with `Content-Type: application/x-protobuf`. The default OpenTelemetry HTTP exporters (`@opentelemetry/exporter-trace-otlp-http` and `@opentelemetry/exporter-logs-otlp-http`) send JSON payloads with `Content-Type: application/json`, causing Aspire to return HTTP 415 and silently drop all telemetry.

This is particularly insidious because:

- No error appears in the application logs
- The app continues to function normally
- The Aspire Dashboard just shows empty pages
- The `-otlp-http` vs `-otlp-proto` package naming difference is subtle

## Solution

### Step 1: Install protobuf-based exporters

```bash
pnpm add @opentelemetry/exporter-trace-otlp-proto @opentelemetry/exporter-logs-otlp-proto
```

### Step 2: Update imports in `server/plugins/otel.ts`

**Before (JSON encoding - doesn't work with Aspire):**

```typescript
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-http'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http'
```

**After (Protobuf encoding - works with Aspire):**

```typescript
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-proto'
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto'
```

The rest of the exporter configuration (URLs, processors) stays the same. Only the import source changes.

### Exporter Package Reference

| Use Case                    | Package                     | Content-Type             |
| --------------------------- | --------------------------- | ------------------------ |
| Browser tracing (via proxy) | `exporter-trace-otlp-http`  | `application/json`       |
| Node.js to Aspire           | `exporter-trace-otlp-proto` | `application/x-protobuf` |
| Node.js logs to Aspire      | `exporter-logs-otlp-proto`  | `application/x-protobuf` |

**Rule of thumb:** If the final destination is Aspire Dashboard, use `-otlp-proto` packages.

## Key Diagnostic Commands

```bash
# Check if Aspire is running
docker ps --filter name=aspire-dashboard

# Check Aspire logs
docker logs aspire-dashboard 2>&1 | grep -i "otlp\|listening"

# Test if endpoint accepts protobuf
curl -s -X POST -H "Content-Type: application/x-protobuf" -d '' \
  http://localhost:4318/v1/traces -w "HTTP %{http_code}\n"

# Verify which exporter packages are installed
grep '@opentelemetry/exporter' package.json
```

## Quick Diagnostic Checklist

When telemetry isn't appearing in Aspire:

1. **Is Aspire running?** `docker ps --filter name=aspire-dashboard`
2. **Is the endpoint reachable?** `curl http://localhost:4318/v1/traces` (expect 403, not "Connection refused")
3. **Check Content-Type acceptance:** POST with `application/x-protobuf` should return 200
4. **Verify package names:** Server-side should use `-otlp-proto`, not `-otlp-http`
5. **Check docker logs:** `docker logs aspire-dashboard` for error details

## Prevention Strategies

- **Comment the import:** Add a note explaining why `-otlp-proto` is required over `-otlp-http`
- **Test on startup:** Add a quick protobuf POST to the OTLP endpoint during plugin initialization to catch misconfigurations early
- **Don't silently catch exporter errors:** Log telemetry export failures at `warn` level so they're visible during development

## Related Documentation

- [Implementation plan](../../plans/2026-04-03-feat-nuxt-otel-aspire-pokemon-plan.md) - Full architecture and design decisions
- [Brainstorm](../../brainstorms/2026-04-03-nuxt-otel-aspire-brainstorm.md) - Initial feature exploration
- Aspire Dashboard Docker image: `mcr.microsoft.com/dotnet/aspire-dashboard:9.0`
