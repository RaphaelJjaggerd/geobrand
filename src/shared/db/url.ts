// The default is the Postgres of docker-compose.yml. Also read by plain `node`
// scripts, so this file imports nothing.
export const databaseUrl = () =>
  process.env.DATABASE_URL || 'postgres://geobrand:geobrand@127.0.0.1:5433/geobrand'
