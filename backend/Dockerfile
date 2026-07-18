# ── build stage ──────────────────────────────────────────────────────────
# node:22 ships npm 10.9.x — must match the npm minor that wrote
# package-lock.json, or `npm ci` rejects the lockfile layout
FROM node:22-alpine AS build
WORKDIR /app
# better-sqlite3 compiles from source when no prebuilt binary matches
RUN apk add --no-cache python3 make g++
COPY package*.json ./
RUN npm ci
COPY tsconfig*.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ── runtime stage ────────────────────────────────────────────────────────
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
# SQLite + logs live on the mounted disk in production (DB_PATH/LOG_DIR)
RUN mkdir -p /data /app/logs
EXPOSE 4000
CMD ["node", "dist/index.js"]
