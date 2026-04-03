import { favorites } from '../../database/schema'
import { db } from '../../utils/db'
import { withSpan } from '../../utils/withSpan'

export default defineEventHandler(() => {
  return withSpan('drizzle', 'db.favorites.list', () => {
    const results = db.select().from(favorites).all()
    return { favorites: results }
  }, { 'db.system': 'sqlite' })
})
