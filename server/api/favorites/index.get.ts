import { db } from '~/server/utils/db'
import { favorites } from '~/server/database/schema'

export default defineEventHandler(() => {
  const results = db.select().from(favorites).all()
  return { favorites: results }
})
