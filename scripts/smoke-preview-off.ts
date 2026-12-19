// The end-to-end specs play as guests, so the smoke database starts with the preview off
// (PRD §3.15) and no go-live conditions (a left-over one would take the site live mid-run);
// e2e/preview.spec.ts turns the preview on for itself.
import postgres from 'postgres'

const sql = postgres(process.env.DATABASE_URL!, { max: 1 })
await sql`update settings set json = jsonb_set(json, '{preview}', 'false') - 'goLiveAt' - 'goLiveSignups' where id = 1`
await sql.end()
