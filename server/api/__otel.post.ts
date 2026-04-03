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
  const endpoint = config.otelEndpoint || 'http://localhost:4318'

  // Fire-and-forget with timeout — trace data is best-effort
  $fetch(`${endpoint}/v1/traces`, {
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
