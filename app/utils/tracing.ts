import type { Attributes, Span } from '@opentelemetry/api'
import { SpanStatusCode, trace } from '@opentelemetry/api'

export function getTracer(scopeName = 'pokedex-app') {
  return trace.getTracer(scopeName)
}

export function withSpan<T>(name: string, fn: (span: Span) => Promise<T>, attributes?: Attributes, scopeName?: string): Promise<T>
export function withSpan<T>(name: string, fn: (span: Span) => T, attributes?: Attributes, scopeName?: string): T
export function withSpan<T>(
  name: string,
  fn: (span: Span) => T | Promise<T>,
  attributes?: Attributes,
  scopeName = 'pokedex-app',
): T | Promise<T> {
  const tracer = trace.getTracer(scopeName)
  return tracer.startActiveSpan(name, (span) => {
    if (attributes)
      span.setAttributes(attributes)
    try {
      const result = fn(span)
      // Duck-type check for thenables (works cross-realm, unlike instanceof Promise)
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
