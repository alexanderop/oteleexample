import type { Context, Span } from '@opentelemetry/api'

declare module 'h3' {
  interface H3EventContext {
    otel?: {
      span: Span
      ctx: Context
      startTime: number
      method: string
      path: string
    }
  }
}
