FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json ./packages/core/
COPY packages/backend/package.json ./packages/backend/
COPY packages/web/package.json ./packages/web/
RUN npm ci --ignore-scripts
COPY packages/core ./packages/core
COPY packages/backend ./packages/backend
COPY packages/web ./packages/web
RUN npm run build

FROM node:24-alpine AS runtime
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/
COPY packages/backend/package.json ./packages/backend/
COPY packages/web/package.json ./packages/web/
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build --chown=node:node /app/packages/core/dist ./packages/core/dist
COPY --from=build --chown=node:node /app/packages/backend/dist ./packages/backend/dist
COPY --from=build --chown=node:node /app/packages/backend/migrations ./packages/backend/migrations
COPY --from=build --chown=node:node /app/packages/web/dist ./packages/web/dist
COPY --chown=node:node scripts/migrate.ts scripts/migrate-docker.ts scripts/cleanup.ts ./scripts/
USER node
ENV HOST=0.0.0.0 PORT=4173 NODE_ENV=production WEB_DIST_ROOT=/app/packages/web/dist
EXPOSE 4173
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4173/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "packages/backend/dist/main.js"]
