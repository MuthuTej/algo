# ── build stage ──────────────────────────────────────────────────────────
FROM node:22-alpine AS build
WORKDIR /app
# better-sqlite3 compiles from source when no prebuilt binary matches
RUN apk add --no-cache python3 make g++
COPY package*.json ./
# npm install (not ci): the lockfile is written on macOS and npm's ci
# validator rejects its picomatch 2/4 hoisting on linux; install
# reconciles the tree while still honouring locked versions
RUN npm install --no-audit --no-fund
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
