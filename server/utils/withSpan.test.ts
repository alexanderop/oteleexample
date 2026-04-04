import { SpanStatusCode } from '@opentelemetry/api'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { assertParentChild, createTestOTelSetup } from '../../tests/helpers/otel'
import { withSpan } from './withSpan'

describe('server withSpan', () => {
  const otel = createTestOTelSetup()

  beforeEach(() => {
    otel.enable()
  })

  afterEach(() => {
    otel.disable()
  })

  it('creates a span for sync function and returns value', () => {
    const result = withSpan('test-tracer', 'sync-op', () => 42)

    expect(result).toBe(42)
    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.name).toBe('sync-op')
    expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
    expect(spans[0]!.instrumentationScope.name).toBe('test-tracer')
  })

  it('creates a span for async function and returns resolved value', async () => {
    const result = await withSpan('test-tracer', 'async-op', async () => 'hello')

    expect(result).toBe('hello')
    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.name).toBe('async-op')
    expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
  })

  it('records error and re-throws for sync failure', () => {
    expect(() => {
      withSpan('test-tracer', 'sync-error', () => {
        throw new Error('sync boom')
      })
    }).toThrow('sync boom')

    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.status.code).toBe(SpanStatusCode.ERROR)
    expect(spans[0]!.status.message).toBe('sync boom')
  })

  it('records error and re-throws for async failure', async () => {
    await expect(
      withSpan('test-tracer', 'async-error', async () => {
        throw new Error('async boom')
      }),
    ).rejects.toThrow('async boom')

    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.status.code).toBe(SpanStatusCode.ERROR)
    expect(spans[0]!.status.message).toBe('async boom')
  })

  it('sets attributes on the span when provided', () => {
    withSpan('test-tracer', 'with-attrs', () => 'ok', { 'db.system': 'sqlite' })

    const spans = otel.getSpans()
    expect(spans[0]!.attributes['db.system']).toBe('sqlite')
  })

  it('handles undefined attributes without error', () => {
    withSpan('test-tracer', 'no-attrs', () => 'ok')

    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
  })

  it('truncates error messages to 200 characters', () => {
    const longMessage = 'x'.repeat(300)

    expect(() => {
      withSpan('test-tracer', 'truncate', () => {
        throw new Error(longMessage)
      })
    }).toThrow()

    const spans = otel.getSpans()
    expect(spans[0]!.status.message).toHaveLength(200)
    expect(spans[0]!.status.message).toBe('x'.repeat(200))
  })

  it('uses "Unknown error" for non-Error thrown values', () => {
    expect(() => {
      withSpan('test-tracer', 'non-error', () => {
        // eslint-disable-next-line no-throw-literal
        throw 'a string error'
      })
    }).toThrow()

    const spans = otel.getSpans()
    expect(spans[0]!.status.message).toBe('Unknown error')
  })

  it('handles null return value via sync path', () => {
    const result = withSpan('test-tracer', 'null-return', () => null)

    expect(result).toBeNull()
    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
  })

  it('handles undefined return value via sync path', () => {
    const result = withSpan('test-tracer', 'undef-return', () => undefined)

    expect(result).toBeUndefined()
    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
  })

  it('handles async void function via async path', async () => {
    const result = await withSpan('test-tracer', 'async-void', async () => {})

    expect(result).toBeUndefined()
    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0]!.status.code).toBe(SpanStatusCode.OK)
  })

  it('nests child spans under parent via context.active()', async () => {
    await withSpan('test-tracer', 'parent', async () => {
      await withSpan('test-tracer', 'child', async () => 'nested')
    })

    const spans = otel.getSpans()
    expect(spans).toHaveLength(2)

    const parent = spans.find(s => s.name === 'parent')!
    const child = spans.find(s => s.name === 'child')!
    assertParentChild(parent, child)
  })

  it('uses the correct tracer name as instrumentationScope', () => {
    withSpan('my-custom-tracer', 'op', () => 'ok')

    const spans = otel.getSpans()
    expect(spans[0]!.instrumentationScope.name).toBe('my-custom-tracer')
  })
})
