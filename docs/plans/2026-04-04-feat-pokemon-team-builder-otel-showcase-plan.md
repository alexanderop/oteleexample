---
title: "feat: Pokemon Team Builder with Rich OTel Trace Trees"
type: feat
status: completed
date: 2026-04-04
---

# Pokemon Team Builder with Rich OTel Trace Trees

## Overview

Add a `/team` page where users build a Pokemon team of up to 6 members with type coverage analysis. The primary goal is generating **rich, multi-span distributed traces** visible in the Aspire Dashboard — each user action should produce a trace tree with 6-10 spans showing parallel operations, sequential chains, conditional logic, error paths, and correlated logs/metrics.

## Problem Statement / Motivation

The current app produces relatively flat traces — a single API call wraps one `withSpan` (PokeAPI fetch or DB query). Traces in Aspire look like 2-3 spans deep at most. This undersells what OTel + Aspire can visualize.

A team builder naturally requires **multi-step server workflows** (validate → fetch → compute → persist → analyze), creating trace trees that showcase:

- Parallel child spans (fetch Pokemon data while querying existing team)
- Sequential chains (validate before insert)
- Conditional spans (cache hit vs miss, team full short-circuit)
- Span events and attributes (type coverage results, warnings)
- Error spans with different status codes (409/404/502)
- Correlated structured logs
- Domain-specific metrics

## Proposed Solution

### Database Schema

Add a `team_members` table in `server/database/schema.ts`:

```typescript
export const teamMembers = sqliteTable('team_members', {
  id: int('id').primaryKey({ autoIncrement: true }),
  pokemonId: int('pokemon_id').notNull().unique(),
  name: text('name').notNull(),
  spriteUrl: text('sprite_url').notNull(),
  types: text('types', { mode: 'json' }).notNull(), // ["fire", "flying"]
  slot: int('slot').notNull().unique(), // 1-6
  createdAt: int('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
})
```

Key constraints: **UNIQUE on `pokemon_id`** (no duplicate Pokemon) and **UNIQUE on `slot`** (one Pokemon per slot). These enforce business rules at the DB level, eliminating TOCTOU race conditions.

### API Endpoints

#### `GET /api/team` — Load team + analysis

Returns the full team with precomputed type coverage analysis.

**Trace tree:**
```
[SERVER] GET /api/team (pokedex-server)
  ├─ db.team.list          (fetch all team members)
  └─ team.analysis         (compute type coverage)
```

**Response shape:**
```json
{
  "members": [
    { "id": 1, "pokemonId": 25, "name": "pikachu", "spriteUrl": "...", "types": ["electric"], "slot": 1 }
  ],
  "coverage": {
    "teamTypes": ["electric", "fire", "water"],
    "offensive": { "superEffective": ["water", "flying", "steel"], "notEffective": ["ground", "dragon"] },
    "weaknesses": ["ground"],
    "uncoveredTypes": ["ghost", "dark"],
    "score": 0.72,
    "recommendations": ["ground", "ghost"]
  }
}
```

#### `POST /api/team` — Add Pokemon to team

The richest trace. Server auto-assigns the lowest available slot.

**Request body:** `{ pokemonId: number }`

**Full distributed trace tree (end-to-end):**
```
[CLIENT] team.addPokemon           (pokedex-app — wraps user action)
  └─ fetch POST /api/team          (auto-instrumented, injects traceparent)
       └─ [SERVER] POST /api/team  (pokedex-server — HTTP request span)
            ├─ team.validate                    ← check team size + duplicates
            │   └─ db.team.count                ← SELECT COUNT(*) + check pokemon_id
            ├─ pokeapi.fetchDetail              ← fetch Pokemon data from PokeAPI
            ├─ team.assignSlot                  ← find lowest available slot
            │   └─ db.team.listSlots            ← SELECT slot FROM team_members
            ├─ db.team.insert                   ← INSERT INTO team_members
            ├─ team.typeCoverage                ← compute coverage analysis
            │   └─ db.team.listTypes            ← SELECT types FROM team_members
            └─ team.buildResponse               ← assemble full response with analysis
```

**That's 10 spans in a single trace** — visible as a rich waterfall in Aspire.

**Span attributes on `team.typeCoverage`:**
- `team.size`: current team size after add
- `team.types_covered`: number of types with super-effective coverage
- `team.coverage_score`: 0.0–1.0 coverage percentage
- `team.weaknesses`: comma-separated weakness types

**Span events:**
- On `team.validate`: event `"team.full"` if size is 6 (before returning 409)
- On `team.validate`: event `"team.duplicate"` if Pokemon already on team
- On `team.typeCoverage`: event `"coverage.warning"` if score < 0.5 with message about gaps

**Error paths:**
| Scenario | Status | Span Status | Metric |
|---|---|---|---|
| Team full (6 members) | 409 | OK (client error) | `team.mutation.errors{reason=team_full}` |
| Duplicate Pokemon | 409 | OK (client error) | `team.mutation.errors{reason=duplicate}` |
| Pokemon not found on PokeAPI | 422 | OK (client error) | `team.mutation.errors{reason=not_found}` |
| PokeAPI timeout/failure | 502 | ERROR | `team.mutation.errors{reason=pokeapi_failure}` |

Note: 422 for "Pokemon not found" instead of 404, since 404 conventionally means "this endpoint doesn't exist."

#### `DELETE /api/team/[pokemonId]` — Remove Pokemon from team

**Trace tree:**
```
[CLIENT] team.removePokemon            (pokedex-app)
  └─ fetch DELETE /api/team/:pokemonId  (auto-instrumented)
       └─ [SERVER] DELETE /api/team/:pokemonId
            ├─ db.team.delete                   ← DELETE WHERE pokemon_id = ?
            ├─ team.typeCoverage                ← recompute coverage
            │   └─ db.team.listTypes
            └─ team.buildResponse               ← assemble response
```

Returns **200 with updated team + coverage** (not 204). This deviates from the favorites pattern but avoids a second GET roundtrip and produces a richer single trace.

#### `DELETE /api/team` — Clear entire team

Bulk-clear all members. Produces an interesting trace and is natural UX for "start over."

**Trace tree:**
```
[SERVER] DELETE /api/team
  ├─ db.team.count          ← log how many removed
  ├─ db.team.deleteAll      ← DELETE FROM team_members
  └─ team.buildResponse     ← return empty team + empty coverage
```

### Type Coverage Engine

**Data source:** Hardcoded 18×18 type effectiveness lookup table in `server/utils/typeChart.ts`. No additional PokeAPI calls — this keeps traces deterministic and fast.

```typescript
// server/utils/typeChart.ts
// Maps attacking type → defending types it is super effective against
export const typeChart: Record<string, string[]> = {
  fire: ['grass', 'ice', 'bug', 'steel'],
  water: ['fire', 'ground', 'rock'],
  // ... all 18 types
}

export function computeTypeCoverage(teamTypes: string[]): TypeCoverage {
  // Offensive: which types can the team hit super-effectively?
  // Weaknesses: which types are super effective against ALL team members?
  // Score: % of all 18 types covered offensively
  // Recommendations: types that would fill the biggest gaps
}
```

The `computeTypeCoverage` function is a pure utility (not a composable — no reactive state).

### Metrics

Add to `server/utils/appMetrics.ts`:

| Metric | Type | Description |
|---|---|---|
| `team.member.count` | UpDownCounter | Delta on add (+1) / remove (-1) / clear (-n) |
| `team.type_coverage.score` | Histogram | Coverage score (0.0–1.0) recorded on every mutation |
| `team.mutation.errors` | Counter | Failed mutations, with `reason` attribute |

### Structured Logs

Every endpoint emits `logInfo()` / `logError()` with trace context (auto-correlated in Aspire):

- `logInfo('Team member added', { pokemonName, slot, teamSize, coverageScore })`
- `logInfo('Team member removed', { pokemonName, teamSize })`
- `logInfo('Team cleared', { previousSize })`
- `logInfo('Type coverage computed', { score, weaknessCount, uncoveredCount })`
- `logError('PokeAPI fetch failed for team add', { pokemonId, error })`

### Client-Side Implementation

#### Page: `app/pages/team.vue`

- Displays current team (6 slots, empty slots shown as placeholders)
- Type coverage visualization (simple colored bars/badges for types covered)
- Search input to find Pokemon to add (reuses existing `GET /api/pokemon` with optional `?search=` param)
- "Clear Team" button

#### Composable: `app/composables/team.ts`

- `useTeam()` — fetches team via `useFetch('/api/team')`, provides `members`, `coverage`, `refresh`
- `useTeamActions()` — exposes `addPokemon(id)`, `removePokemon(id)`, `clearTeam()` with pending state tracking

Both mutation functions wrap their `$fetch` calls in client-side `withSpan()` from `app/utils/tracing.ts`:

```typescript
async function addPokemon(pokemonId: number) {
  return withSpan('team.addPokemon', async (span) => {
    span.setAttribute('pokemon.id', pokemonId)
    const result = await $fetch('/api/team', {
      method: 'POST',
      body: { pokemonId },
    })
    span.setAttribute('team.size', result.members.length)
    span.setAttribute('team.coverage_score', result.coverage.score)
    return result
  })
}
```

#### Navigation

Add "Team" link to `app/layouts/default.vue` nav bar alongside Pokemon and Pokedex.

#### Add-to-Team from Detail Page

On `app/pages/pokemon/[id].vue`, add an "Add to Team" button (alongside the existing favorite toggle). This creates a cross-page flow:

```
[CLIENT] navigation /pokemon/25    (router span)
  └─ fetch GET /api/pokemon/25     (auto)
[CLIENT] team.addFromDetail        (user clicks "Add to Team")
  └─ fetch POST /api/team          (auto, with traceparent)
       └─ [SERVER trace tree...]
```

### Tests

#### Server-side: `server/utils/typeChart.test.ts`

- Test the pure type coverage computation function
- Verify coverage score calculation
- Verify weakness detection
- Verify recommendations

#### Server-side: `tests/server/team-api.test.ts`

- Use `createTestOTelSetup()` from `tests/helpers/otel.ts`
- Assert span creation, nesting, and attributes for add/remove/clear flows
- Assert error spans for team-full and duplicate cases

## Technical Considerations

### Architecture

- Follows existing patterns exactly: Nitro API routes + `withSpan` + `getAppMetrics()` + `logInfo()`
- Type chart is a static lookup — no external dependency, deterministic traces
- Single `team_members` table with DB-level uniqueness constraints handles concurrency
- No user/session scoping (matches existing favorites pattern — this is a single-user demo app)

### Performance

- Type coverage computation is O(team_size × 18) — negligible
- Each "Add Pokemon" makes one PokeAPI call (same as the existing detail endpoint)
- `GET /api/team` is purely local (DB + computation) — fast

### What's Out of Scope

- Team reordering (slot reassignment)
- Move sets or abilities in coverage calculation
- Multi-user / authentication
- Pokemon search endpoint (reuse existing list endpoint)
- Fancy UI animations

## Acceptance Criteria

### Functional

- [x] `GET /api/team` returns team members with type coverage analysis
- [x] `POST /api/team` validates, fetches, computes coverage, persists, returns updated team
- [x] `DELETE /api/team/[pokemonId]` removes member, recomputes, returns updated team
- [x] `DELETE /api/team` clears all members
- [x] Team limited to 6 members (409 on overflow)
- [x] No duplicate Pokemon (409 on duplicate)
- [x] Type coverage shows offensive coverage, weaknesses, score, and recommendations
- [x] "Add to Team" button on Pokemon detail page
- [x] `/team` page shows team grid + coverage visualization

### Observability

- [x] `POST /api/team` trace has 8+ spans visible in Aspire waterfall
- [x] Client-side `team.addPokemon` span is the distributed trace root
- [x] Server spans nest correctly under the client fetch span (W3C traceparent)
- [x] Span attributes include `team.size`, `team.coverage_score`, `team.weaknesses`
- [x] Span events for `team.full`, `team.duplicate`, `coverage.warning`
- [x] Error traces show `SpanStatusCode.ERROR` only for 5xx (PokeAPI failure)
- [x] `team.member.count`, `team.type_coverage.score`, `team.mutation.errors` metrics appear in Aspire
- [x] Structured logs correlated to traces in Aspire's log view
- [x] `GET /api/team` and `DELETE` endpoints also produce properly nested traces

### Quality

- [x] Type chart utility has unit tests
- [ ] Team API spans tested with `createTestOTelSetup()` helper
- [x] Zod v4 validation on POST request body
- [x] DB constraints (UNIQUE on pokemon_id and slot) enforced

## Files to Create / Modify

### New Files
| File | Purpose |
|---|---|
| `server/api/team/index.get.ts` | GET team + coverage |
| `server/api/team/index.post.ts` | Add Pokemon to team |
| `server/api/team/index.delete.ts` | Clear entire team |
| `server/api/team/[pokemonId].delete.ts` | Remove single Pokemon |
| `server/utils/typeChart.ts` | 18×18 type effectiveness lookup + `computeTypeCoverage()` |
| `server/utils/typeChart.test.ts` | Unit tests for type coverage |
| `app/pages/team.vue` | Team builder page |
| `app/composables/team.ts` | `useTeam()` + `useTeamActions()` |
| `tests/server/team-api.test.ts` | API span tests |

### Modified Files
| File | Change |
|---|---|
| `server/database/schema.ts` | Add `teamMembers` table |
| `server/utils/appMetrics.ts` | Add team metrics |
| `app/layouts/default.vue` | Add "Team" nav link |
| `app/pages/pokemon/[id].vue` | Add "Add to Team" button |

## References

- Existing favorites CRUD pattern: `server/api/favorites/`
- Server `withSpan`: `server/utils/withSpan.ts`
- Client `withSpan`: `app/utils/tracing.ts`
- OTel test helper: `tests/helpers/otel.ts`
- Metrics singleton: `server/utils/appMetrics.ts`
- Aspire OTLP encoding gotcha: `docs/solutions/integration-issues/aspire-dashboard-otlp-protobuf-encoding.md`
- Server OTel best practices: `docs/solutions/best-practices/server-side-otel-instrumentation-nitro-nuxt.md`
