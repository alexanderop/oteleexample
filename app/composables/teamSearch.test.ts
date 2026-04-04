import { afterEach, describe, expect, it, vi } from 'vitest'
import { normalizeTeamSearchQuery, searchTeamPokemon } from './teamSearch'

describe('teamSearch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('normalizes user input before lookup', () => {
    expect(normalizeTeamSearchQuery('  Psyduck  ')).toBe('psyduck')
  })

  it('returns an empty result for blank queries', async () => {
    vi.stubGlobal('$fetch', vi.fn())

    await expect(searchTeamPokemon('   ')).resolves.toEqual([])
    expect(globalThis.$fetch).not.toHaveBeenCalled()
  })

  it('returns a single mapped result for exact name lookup', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockResolvedValue({
      id: 54,
      name: 'psyduck',
      spriteUrl: 'https://example.com/psyduck.png',
    }))

    await expect(searchTeamPokemon('Psyduck')).resolves.toEqual([{
      id: 54,
      name: 'psyduck',
      spriteUrl: 'https://example.com/psyduck.png',
    }])
    expect(globalThis.$fetch).toHaveBeenCalledWith('/api/pokemon/psyduck')
  })

  it('returns no results when the pokemon does not exist', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue({ statusCode: 404 }))

    await expect(searchTeamPokemon('missingno')).resolves.toEqual([])
  })

  it('rethrows non-404 lookup failures', async () => {
    vi.stubGlobal('$fetch', vi.fn().mockRejectedValue({ statusCode: 500 }))

    await expect(searchTeamPokemon('psyduck')).rejects.toEqual({ statusCode: 500 })
  })
})