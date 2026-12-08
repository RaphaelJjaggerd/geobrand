# The production image of the app: migrates, then serves on port 3000.
# Needs DATABASE_URL, BETTER_AUTH_SECRET and BETTER_AUTH_URL; SENTRY_DSN is optional.
FROM node:26-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.5.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG VITE_SENTRY_DSN
RUN pnpm build

# .output holds the server with its dependencies and the bundled migrate step.
FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/.output ./.output
COPY --from=build /app/drizzle ./drizzle
USER node
EXPOSE 3000
CMD ["sh", "-c", "node .output/migrate.mjs && exec node .output/server/index.mjs"]
