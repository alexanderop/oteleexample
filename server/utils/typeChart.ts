const ALL_TYPES = [
  'normal',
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
] as const

export type PokemonType = typeof ALL_TYPES[number]

/** Maps attacking type → defending types it is super effective against */
const superEffective: Record<PokemonType, PokemonType[]> = {
  normal: [],
  fire: ['grass', 'ice', 'bug', 'steel'],
  water: ['fire', 'ground', 'rock'],
  electric: ['water', 'flying'],
  grass: ['water', 'ground', 'rock'],
  ice: ['grass', 'ground', 'flying', 'dragon'],
  fighting: ['normal', 'ice', 'rock', 'dark', 'steel'],
  poison: ['grass', 'fairy'],
  ground: ['fire', 'electric', 'poison', 'rock', 'steel'],
  flying: ['grass', 'fighting', 'bug'],
  psychic: ['fighting', 'poison'],
  bug: ['grass', 'psychic', 'dark'],
  rock: ['fire', 'ice', 'flying', 'bug'],
  ghost: ['psychic', 'ghost'],
  dragon: ['dragon'],
  dark: ['psychic', 'ghost'],
  steel: ['ice', 'rock', 'fairy'],
  fairy: ['fighting', 'dragon', 'dark'],
}

/** Maps defending type → attacking types it is weak to */
const weakTo: Record<PokemonType, PokemonType[]> = {
  normal: ['fighting'],
  fire: ['water', 'ground', 'rock'],
  water: ['electric', 'grass'],
  electric: ['ground'],
  grass: ['fire', 'ice', 'poison', 'flying', 'bug'],
  ice: ['fire', 'fighting', 'rock', 'steel'],
  fighting: ['flying', 'psychic', 'fairy'],
  poison: ['ground', 'psychic'],
  ground: ['water', 'grass', 'ice'],
  flying: ['electric', 'ice', 'rock'],
  psychic: ['bug', 'ghost', 'dark'],
  bug: ['fire', 'flying', 'rock'],
  rock: ['water', 'grass', 'fighting', 'ground', 'steel'],
  ghost: ['ghost', 'dark'],
  dragon: ['ice', 'dragon', 'fairy'],
  dark: ['fighting', 'bug', 'fairy'],
  steel: ['fire', 'fighting', 'ground'],
  fairy: ['poison', 'steel'],
}

export interface TypeCoverage {
  teamTypes: string[]
  offensive: {
    superEffective: string[]
    notEffective: string[]
  }
  weaknesses: string[]
  uncoveredTypes: string[]
  score: number
  recommendations: string[]
}

export function computeTypeCoverage(teamTypes: string[]): TypeCoverage {
  const uniqueTypes = [...new Set(teamTypes)] as PokemonType[]

  // Offensive: which defending types can the team hit super-effectively?
  const coveredOffensive = new Set<string>()
  for (const t of uniqueTypes) {
    const hits = superEffective[t]
    if (hits) {
      for (const h of hits) coveredOffensive.add(h)
    }
  }

  const uncoveredTypes = ALL_TYPES.filter(t => !coveredOffensive.has(t))

  // Defensive weaknesses: types that are super effective against any team type
  const weaknessSet = new Set<string>()
  for (const t of uniqueTypes) {
    const weak = weakTo[t]
    if (weak) {
      for (const w of weak) weaknessSet.add(w)
    }
  }

  // Score: percentage of all 18 types covered offensively
  const score = Math.round((coveredOffensive.size / ALL_TYPES.length) * 100) / 100

  // Recommendations: types that would cover the most uncovered types
  const recommendations = rankRecommendations(coveredOffensive, 3)

  return {
    teamTypes: uniqueTypes,
    offensive: {
      superEffective: [...coveredOffensive].sort(),
      notEffective: uncoveredTypes,
    },
    weaknesses: [...weaknessSet].sort(),
    uncoveredTypes: uncoveredTypes.sort(),
    score,
    recommendations,
  }
}

/** Rank types by how many currently-uncovered types they would add offensive coverage for */
function rankRecommendations(alreadyCovered: Set<string>, limit: number): string[] {
  const candidates: { type: string, newCoverage: number }[] = []

  for (const t of ALL_TYPES) {
    const hits = superEffective[t] || []
    const newCoverage = hits.filter(h => !alreadyCovered.has(h)).length
    if (newCoverage > 0) {
      candidates.push({ type: t, newCoverage })
    }
  }

  candidates.sort((a, b) => b.newCoverage - a.newCoverage)
  return candidates.slice(0, limit).map(c => c.type)
}
