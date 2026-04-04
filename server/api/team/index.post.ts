import { trace } from '@opentelemetry/api'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod/v4'
import { teamMembers } from '../../database/schema'
import { db } from '../../utils/db'
import { buildTeamResponse, MAX_TEAM_SIZE } from '../../utils/teamResponse'
import { withSpan } from '../../utils/withSpan'

const addToTeamSchema = z.object({
  pokemonId: z.number().int().min(1).max(100000),
})

export default defineEventHandler(async (event) => {
  const body = await readBody(event)
  const parsed = addToTeamSchema.safeParse(body)

  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid request body' })
  }

  const { pokemonId } = parsed.data

  return withSpan('team', 'team.add', async () => {
    const validation = withSpan('team', 'team.validate', () => {
      const span = trace.getActiveSpan()

      const countResult = withSpan('drizzle', 'db.team.count', () => {
        const row = db.select({ count: sql<number>`count(*)` }).from(teamMembers).get()
        return row?.count ?? 0
      }, { 'db.system': 'sqlite', 'db.statement': 'SELECT count(*) FROM team_members' }) as number

      span?.setAttribute('team.current_size', countResult)

      if (countResult >= MAX_TEAM_SIZE) {
        span?.addEvent('team.full', { 'team.size': countResult })
        getAppMetrics().teamMutationErrors.add(1, { reason: 'team_full' })
        throw createError({ statusCode: 409, statusMessage: `Team is full (max ${MAX_TEAM_SIZE})` })
      }

      const existing = withSpan('drizzle', 'db.team.checkDuplicate', () => {
        return db.select().from(teamMembers).where(eq(teamMembers.pokemonId, pokemonId)).get()
      }, { 'db.system': 'sqlite', 'pokemon.id': pokemonId })

      if (existing) {
        span?.addEvent('team.duplicate', { 'pokemon.id': pokemonId })
        getAppMetrics().teamMutationErrors.add(1, { reason: 'duplicate' })
        throw createError({ statusCode: 409, statusMessage: 'Pokemon already on team' })
      }

      return { currentSize: countResult }
    }, { 'pokemon.id': pokemonId }) as { currentSize: number }

    const pokemon = await withSpan('pokeapi', 'pokeapi.fetchDetail', async () => {
      const start = performance.now()
      try {
        const data = await $fetch<{
          id: number
          name: string
          types: { type: { name: string } }[]
          sprites: { front_default: string }
        }>(`https://pokeapi.co/api/v2/pokemon/${pokemonId}`)

        const duration = (performance.now() - start) / 1000
        const { pokeapiCallCount, pokeapiDuration } = getAppMetrics()
        pokeapiCallCount.add(1, { 'pokeapi.endpoint': 'detail' })
        pokeapiDuration.record(duration, { 'pokeapi.endpoint': 'detail' })

        return {
          id: data.id,
          name: data.name,
          types: data.types.map(t => t.type.name),
          spriteUrl: data.sprites.front_default,
        }
      }
      catch (e: unknown) {
        const duration = (performance.now() - start) / 1000
        getAppMetrics().pokeapiDuration.record(duration, { 'pokeapi.endpoint': 'detail' })

        if (e instanceof Error && 'statusCode' in e && (e as any).statusCode === 404) {
          getAppMetrics().teamMutationErrors.add(1, { reason: 'not_found' })
          throw createError({ statusCode: 422, statusMessage: 'Pokemon not found' })
        }
        getAppMetrics().teamMutationErrors.add(1, { reason: 'pokeapi_failure' })
        logError('PokeAPI fetch failed for team add', { 'pokemon.id': pokemonId, 'error': String(e) })
        throw createError({ statusCode: 502, statusMessage: 'Failed to fetch Pokemon data' })
      }
    }, { 'pokemon.id': pokemonId })

    const slot = withSpan('team', 'team.assignSlot', () => {
      const usedSlots = withSpan('drizzle', 'db.team.listSlots', () => {
        return db.select({ slot: teamMembers.slot }).from(teamMembers).all().map(r => r.slot)
      }, { 'db.system': 'sqlite', 'db.statement': 'SELECT slot FROM team_members' }) as number[]

      const usedSet = new Set(usedSlots)
      for (let i = 1; i <= MAX_TEAM_SIZE; i++) {
        if (!usedSet.has(i))
          return i
      }
      return MAX_TEAM_SIZE
    }) as number

    withSpan('drizzle', 'db.team.insert', () => {
      db.insert(teamMembers).values({
        pokemonId: pokemon.id,
        name: pokemon.name,
        spriteUrl: pokemon.spriteUrl,
        types: pokemon.types,
        slot,
      }).run()
    }, {
      'db.system': 'sqlite',
      'db.statement': 'INSERT INTO team_members (pokemon_id, name, sprite_url, types, slot) VALUES (?, ?, ?, ?, ?)',
      'pokemon.id': pokemon.id,
      'pokemon.name': pokemon.name,
      'team.slot': slot,
    })

    getAppMetrics().teamMemberCount.add(1)

    logInfo(`Team member added: ${pokemon.name}`, {
      'pokemon.id': pokemon.id,
      'pokemon.name': pokemon.name,
      'team.slot': slot,
      'team.size': validation.currentSize + 1,
    })

    return buildTeamResponse()
  }, { 'pokemon.id': pokemonId })
})
