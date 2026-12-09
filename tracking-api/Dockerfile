# syntax=docker/dockerfile:1

ARG NODE_VERSION=26

# ──────────────────────────────────────────────────────────────
# Stage 1 : build — compile le TypeScript puis élague les devDependencies
# ──────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION} AS build

WORKDIR /app

# Dépendances d'abord : cette couche reste en cache tant que le lockfile ne change pas
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci --ignore-scripts --no-audit --no-fund

# Sources et configuration de compilation
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src

# Build (tsc + tsc-alias), puis on ne garde que les dépendances de production
RUN npm run build \
 && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

# ──────────────────────────────────────────────────────────────
# Stage 2 : production — runtime minimal, utilisateur non root
# ──────────────────────────────────────────────────────────────
FROM node:${NODE_VERSION}-slim AS production

ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps \
    PORT=3000

WORKDIR /app

# Fichiers appartenant à root et en lecture seule pour l'utilisateur "node" :
# le process ne peut pas modifier son propre code
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist

USER node

EXPOSE 3000

# Forme exec : node est PID 1 et reçoit SIGTERM directement (enableShutdownHooks)
CMD ["node", "dist/main.js"]