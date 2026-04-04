import { describe, expect, it } from 'vitest'
import { shouldIgnore } from './shouldIgnore'

describe('shouldIgnore', () => {
  it.each([
    ['/_nuxt/foo.js', true],
    ['/_nuxt', true],
    ['/_fonts/inter.woff2', true],
    ['/__nuxt_vite_node__/bar', true],
    ['/api/__otel', true],
    ['/favicon.ico', true],
    ['/api/pokemon', false],
    ['/api/favorites', false],
    ['/', false],
    ['', false],
    ['/api/__otel/extra', false],
  ])('shouldIgnore(%j) returns %s', (path, expected) => {
    expect(shouldIgnore(path)).toBe(expected)
  })
})
