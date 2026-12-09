// Column helpers the feature schema files share. drizzle-kit reads them, so
// they import nothing from the app.
import { integer, timestamp } from 'drizzle-orm/pg-core'

/** A timestamp with time zone. */
export const at = (name: string) => timestamp(name, { withTimezone: true })

export const createdAt = () => at('created_at').notNull().defaultNow()

export const id = () => integer('id').primaryKey().generatedByDefaultAsIdentity()
