import type { Span } from '@opentelemetry/api'
import { SpanStatusCode } from '@opentelemetry/api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertParentChild, createTestOTelSetup } from '../../tests/helpers/otel'
import { getTracer, withSpan } from './tracing'

describe('client tracing utils', () => {
  const otel = createTestOTelSetup()

  beforeEach(() => {
    otel.enable()
  })

  afterEach(() => {
    otel.disable()
  })

  describe('getTracer', () => {
    it('returns tracer with default scope name', () => {
      const tracer = getTracer()
      tracer.startSpan('test').end()

      const spans = otel.getSpans()
      expect(spans[0]!.instrumentationScope.name).toBe('pokedex-app')
    })

    it('returns tracer with custom scope name', () => {
      const tracer = getTracer('custom-scope')
      tracer.startSpan('test').end()

      const spans = otel.getSpans()
      expect(spans[0]!.instrumentationScope.name).toBe('custom-scope')
    })
  })

  describe('withSpan', () => {
    it('creates a span for sync function and returns value', () => {
      const result = withSpan('sync-op', () => 42)

      expect(result).toBe(42)
      const spans = otel.getSpans()
      expect(spans).toHaveLength(1)
      expect(spans[0]!.name).toBe('sync-op')
      expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
    })

    it('creates a span for async function and returns resolved value', async () => {
      const result = await withSpan('async-op', async () => 'hello')

      expect(result).toBe('hello')
      const spans = otel.getSpans()
      expect(spans).toHaveLength(1)
      expect(spans[0]!.name).toBe('async-op')
      expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
    })

    it('passes the span to the callback function', () => {
      let capturedSpan: Span | undefined
      withSpan('span-arg', (span) => {
        capturedSpan = span
        span.setAttribute('custom.attr', 'value')
      })

      expect(capturedSpan).toBeDefined()
      const spans = otel.getSpans()
      expect(spans[0]!.attributes['custom.attr']).toBe('value')
    })

    it('records error and re-throws for sync failure', () => {
      expect(() => {
        withSpan('sync-error', () => {
          throw new Error('sync boom')
        })
      }).toThrow('sync boom')

      const spans = otel.getSpans()
      expect(spans[0]!.status.code).toBe(SpanStatusCode.ERROR)
      expect(spans[0]!.status.message).toBe('sync boom')
    })

    it('records error and re-throws for async failure', async () => {
      await expect(
        withSpan('async-error', async () => {
          throw new Error('async boom')
        }),
      ).rejects.toThrow('async boom')

      const spans = otel.getSpans()
      expect(spans[0]!.status.code).toBe(SpanStatusCode.ERROR)
      expect(spans[0]!.status.message).toBe('async boom')
    })

    it('sets attributes on the span when provided', () => {
      withSpan('with-attrs', () => 'ok', { component: 'pokemon-card' })

      const spans = otel.getSpans()
      expect(spans[0]!.attributes.component).toBe('pokemon-card')
    })

    it('uses default scope name pokedex-app', () => {
      withSpan('default-scope', () => 'ok')

      const spans = otel.getSpans()
      expect(spans[0]!.instrumentationScope.name).toBe('pokedex-app')
    })

    it('uses custom scope name when provided', () => {
      withSpan('custom-scope', () => 'ok', undefined, 'my-scope')

      const spans = otel.getSpans()
      expect(spans[0]!.instrumentationScope.name).toBe('my-scope')
    })

    it('truncates error messages to 200 characters', () => {
      const longMessage = 'x'.repeat(300)

      expect(() => {
        withSpan('truncate', () => {
          throw new Error(longMessage)
        })
      }).toThrow()

      const spans = otel.getSpans()
      expect(spans[0]!.status.message).toHaveLength(200)
    })

    it('uses "Unknown error" for non-Error thrown values', () => {
      expect(() => {
        withSpan('non-error', () => {
          // eslint-disable-next-line no-throw-literal
          throw 'a string error'
        })
      }).toThrow()

      const spans = otel.getSpans()
      expect(spans[0]!.status.message).toBe('Unknown error')
    })

    it('nests child spans under parent via startActiveSpan', async () => {
      await withSpan('parent', async () => {
        await withSpan('child', async () => 'nested')
      })

      const spans = otel.getSpans()
      expect(spans).toHaveLength(2)

      const parent = spans.find(s => s.name === 'parent')!
      const child = spans.find(s => s.name === 'child')!
      assertParentChild(parent, child)
    })
  })
})
