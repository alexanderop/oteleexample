import type { NavigationFailure, RouteLocationNormalized, Router } from 'vue-router'
import { SpanStatusCode } from '@opentelemetry/api'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NavigationFailureType } from 'vue-router'
import { createTestOTelSetup } from '../helpers/otel'

let beforeEachHook: (to: RouteLocationNormalized, from: RouteLocationNormalized) => void
let afterEachHook: (to: RouteLocationNormalized, from: RouteLocationNormalized, failure?: NavigationFailure | void) => void

vi.stubGlobal('defineNuxtPlugin', (fn: () => void) => fn())
vi.stubGlobal('useRouter', () => ({
  beforeEach: (fn: typeof beforeEachHook) => { beforeEachHook = fn },
  afterEach: (fn: typeof afterEachHook) => { afterEachHook = fn },
} as unknown as Router))

function createRoute(overrides: Partial<RouteLocationNormalized> = {}): RouteLocationNormalized {
  return {
    fullPath: '/pokemon/25',
    path: '/pokemon/25',
    name: 'pokemon-id',
    params: {},
    query: {},
    hash: '',
    matched: [],
    redirectedFrom: undefined,
    meta: {},
    ...overrides,
  } as RouteLocationNormalized
}

describe('router-tracing plugin', () => {
  const otel = createTestOTelSetup()

  beforeEach(async () => {
    otel.enable()
    await import('../../app/plugins/router-tracing.client')
  })

  afterEach(() => {
    otel.disable()
    vi.resetModules()
  })

  it('creates a span on successful navigation', () => {
    const from = createRoute({ fullPath: '/', name: 'index' })
    const to = createRoute({ fullPath: '/pokemon/25', name: 'pokemon-id' })

    beforeEachHook(to, from)
    afterEachHook(to, from)

    const spans = otel.getSpans()
    expect(spans).toHaveLength(1)
    expect(spans[0].name).toBe('navigation')
    expect(spans[0].attributes['route.from']).toBe('/')
    expect(spans[0].attributes['route.to']).toBe('/pokemon/25')
    expect(spans[0].attributes['route.name']).toBe('pokemon-id')
    expect(spans[0].status.code).toBe(SpanStatusCode.OK)
  })

  it('records error status on navigation failure', () => {
    const from = createRoute({ fullPath: '/' })
    const to = createRoute({ fullPath: '/pokemon/25' })

    beforeEachHook(to, from)
    const failure = { message: 'Navigation aborted', type: NavigationFailureType.aborted } as NavigationFailure
    afterEachHook(to, from, failure)

    const spans = otel.getSpans()
    expect(spans[0].status.code).toBe(SpanStatusCode.ERROR)
    expect(spans[0].status.message).toBe('Navigation aborted')
  })

  it('cleans up _otelSpan from route meta after afterEach', () => {
    const from = createRoute({ fullPath: '/' })
    const to = createRoute({ fullPath: '/pokemon/25' })

    beforeEachHook(to, from)
    expect(to.meta._otelSpan).toBeDefined()

    afterEachHook(to, from)
    expect(to.meta._otelSpan).toBeUndefined()
  })

  it('handles missing span in afterEach gracefully', () => {
    const from = createRoute({ fullPath: '/' })
    const to = createRoute({ fullPath: '/pokemon/25' })

    expect(() => afterEachHook(to, from)).not.toThrow()

    const spans = otel.getSpans()
    expect(spans).toHaveLength(0)
  })
})
