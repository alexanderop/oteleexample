import { describe, expect, it } from 'vitest'
import { computeTypeCoverage } from './typeChart'

describe('computeTypeCoverage', () => {
  it('returns empty coverage for no types', () => {
    const result = computeTypeCoverage([])

    expect(result.teamTypes).toEqual([])
    expect(result.offensive.superEffective).toEqual([])
    expect(result.score).toBe(0)
    expect(result.weaknesses).toEqual([])
    expect(result.uncoveredTypes).toHaveLength(18)
  })

  it('computes coverage for a single fire type', () => {
    const result = computeTypeCoverage(['fire'])

    expect(result.teamTypes).toEqual(['fire'])
    expect(result.offensive.superEffective).toContain('grass')
    expect(result.offensive.superEffective).toContain('ice')
    expect(result.offensive.superEffective).toContain('bug')
    expect(result.offensive.superEffective).toContain('steel')
    expect(result.offensive.superEffective).toHaveLength(4)
    expect(result.weaknesses).toContain('water')
    expect(result.weaknesses).toContain('ground')
    expect(result.weaknesses).toContain('rock')
    expect(result.score).toBeCloseTo(4 / 18, 2)
  })

  it('deduplicates team types', () => {
    const result = computeTypeCoverage(['fire', 'fire', 'fire'])

    expect(result.teamTypes).toEqual(['fire'])
    expect(result.offensive.superEffective).toHaveLength(4)
  })

  it('combines coverage from multiple types', () => {
    const result = computeTypeCoverage(['fire', 'water'])

    // fire covers: grass, ice, bug, steel
    // water covers: fire, ground, rock
    // combined: 7 unique types
    expect(result.offensive.superEffective).toHaveLength(7)
    expect(result.score).toBeCloseTo(7 / 18, 2)
  })

  it('computes weaknesses as union of all type weaknesses', () => {
    const result = computeTypeCoverage(['fire', 'grass'])

    // fire weak to: water, ground, rock
    // grass weak to: fire, ice, poison, flying, bug
    expect(result.weaknesses).toContain('water')
    expect(result.weaknesses).toContain('ground')
    expect(result.weaknesses).toContain('ice')
    expect(result.weaknesses).toContain('poison')
  })

  it('returns recommendations that fill coverage gaps', () => {
    const result = computeTypeCoverage(['normal'])

    // normal covers nothing offensively, so recommendations should be high-coverage types
    expect(result.recommendations).toHaveLength(3)
    // Each recommendation should be a valid type
    for (const rec of result.recommendations) {
      expect(typeof rec).toBe('string')
    }
  })

  it('returns fewer recommendations when coverage is already high', () => {
    // A diverse team covering most types
    const result = computeTypeCoverage(['fire', 'water', 'electric', 'grass', 'ice', 'fighting', 'ground'])

    expect(result.score).toBeGreaterThan(0.7)
    // Should still have some recommendations (up to 3)
    expect(result.recommendations.length).toBeLessThanOrEqual(3)
  })

  it('uncoveredTypes matches notEffective', () => {
    const result = computeTypeCoverage(['electric'])

    expect(result.uncoveredTypes).toEqual(result.offensive.notEffective)
  })

  it('score reaches 1.0 with full type coverage', () => {
    // Use enough types to cover all 18 offensively
    const result = computeTypeCoverage([
      'fire',
      'water',
      'electric',
      'grass',
      'ice',
      'fighting',
      'poison',
      'ground',
      'flying',
      'psychic',
      'bug',
      'rock',
      'ghost',
      'dragon',
      'dark',
      'steel',
      'fairy',
    ])

    expect(result.score).toBe(1)
    expect(result.uncoveredTypes).toHaveLength(0)
    expect(result.recommendations).toHaveLength(0)
  })
})
