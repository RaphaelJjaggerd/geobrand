# The rooms service image: one bundled file, plus the map it scores with.
# Needs ROOMS_SECRET and APP_URL (the app's address, for the signed calls); PORT defaults to 3200.
# Build from the repo root: docker build -f rooms/Dockerfile .
FROM node:26-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.5.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm rooms:build

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
# The service loads the same built map file the app server does, from MAP_DIR.
ENV MAP_DIR=public/map
COPY --from=build /app/rooms/dist/rooms.mjs ./rooms.mjs
COPY --from=build /app/public/map ./public/map
USER node
EXPOSE 3200
CMD ["node", "rooms.mjs"]
