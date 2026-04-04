import type { ReadableSpan } from '@opentelemetry/sdk-trace-base'
import { context, trace } from '@opentelemetry/api'
import { AsyncHooksContextManager } from '@opentelemetry/context-async-hooks'
import { InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-base'
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node'
import { expect } from 'vitest'

/** Pattern from @scayle/nuxt-opentelemetry — provider is shared, only context manager is toggled between tests. */
export function createTestOTelSetup() {
  const exporter = new InMemorySpanExporter()
  const processor = new SimpleSpanProcessor(exporter)
  const provider = new NodeTracerProvider({
    spanProcessors: [processor],
  })
  const contextManager = new AsyncHooksContextManager()

  trace.setGlobalTracerProvider(provider)
  context.setGlobalContextManager(contextManager)

  return {
    exporter,
    provider,
    contextManager,
    enable() {
      contextManager.enable()
    },
    disable() {
      contextManager.disable()
      processor.forceFlush()
      exporter.reset()
    },
    shutdown() {
      return provider.shutdown()
    },
    getSpans(): ReadableSpan[] {
      return exporter.getFinishedSpans()
    },
  }
}

/** Validate parent-child span relationship */
export function assertParentChild(parent: ReadableSpan, child: ReadableSpan) {
  expect(child.parentSpanContext?.spanId).toBe(parent.spanContext().spanId)
  expect(child.spanContext().traceId).toBe(parent.spanContext().traceId)
}
