// The end-to-end specs play as guests, so the smoke database starts with the preview off
// (PRD Â§3.15); e2e/preview.spec.ts turns it on for itself.
import postgres from 'postgres'

const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
await sql`update settings set json = jsonb_set(json, '{preview}', 'false') where id = 1`
await sql.end()
