import { int, sqliteTable, text } from 'drizzle-orm/sqlite-core'

export const favorites = sqliteTable('favorites', {
  id: int('id').primaryKey({ autoIncrement: true }),
  pokemonId: int('pokemon_id').notNull().unique(),
  name: text('name').notNull(),
  spriteUrl: text('sprite_url').notNull(),
  createdAt: int('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
})

export const teamMembers = sqliteTable('team_members', {
  id: int('id').primaryKey({ autoIncrement: true }),
  pokemonId: int('pokemon_id').notNull().unique(),
  name: text('name').notNull(),
  spriteUrl: text('sprite_url').notNull(),
  types: text('types', { mode: 'json' }).$type<string[]>().notNull(),
  slot: int('slot').notNull().unique(),
  createdAt: int('created_at', { mode: 'timestamp' })
    .notNull()
    .$defaultFn(() => new Date()),
})
