import type { Attributes, Context } from '@opentelemetry/api'
import { context, SpanStatusCode, trace } from '@opentelemetry/api'

/**
 * Wraps a function with an OTel span that handles status and end() in all paths.
 * Works with both sync and async functions (better-sqlite3 is sync, $fetch is async).
 *
 * Pass `parentCtx` (from `event.context._otelCtx`) to nest under the request span.
 */
export function withSpan<T>(
  tracerName: string,
  spanName: string,
  fn: () => T | Promise<T>,
  attributes?: Attributes,
  parentCtx?: Context,
): T | Promise<T> {
  const tracer = trace.getTracer(tracerName)
  const ctx = parentCtx ?? context.active()

  return tracer.startActiveSpan(spanName, {}, ctx, (span) => {
    if (attributes)
      span.setAttributes(attributes)
    try {
      const result = fn()
      if (result != null && typeof (result as any).then === 'function') {
        return (result as Promise<unknown>)
          .then((v) => {
            span.setStatus({ code: SpanStatusCode.OK })
            return v
          })
          .catch((e: unknown) => {
            span.setStatus({
              code: SpanStatusCode.ERROR,
              message: e instanceof Error ? e.message.slice(0, 200) : 'Unknown error',
            })
            throw e
          })
          .finally(() => span.end()) as T
      }
      span.setStatus({ code: SpanStatusCode.OK })
      span.end()
      return result
    }
    catch (e: unknown) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: e instanceof Error ? e.message.slice(0, 200) : 'Unknown error',
      })
      span.end()
      throw e
    }
  })
}
