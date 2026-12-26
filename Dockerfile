# syntax=docker/dockerfile:1
# Two images from one file: `--target api` and `--target web`. The last one, `hosted`, is the API for Vercel.
FROM node:24-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# The bundled Postgres and the test browsers are for local work only, so install scripts stay off.
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM deps AS build-web
COPY . .
# Rewrites are fixed when the app is built, so the API's address inside the network goes in here.
ARG API_URL=http://api:4000
ARG NEXT_PUBLIC_SOCKET_URL=http://localhost:4000
ARG NEXT_PUBLIC_SUPPORT_EMAIL
ARG NEXT_PUBLIC_GITHUB_URL
ARG NEXT_PUBLIC_PORTFOLIO_URL
ENV API_URL=$API_URL NEXT_PUBLIC_SOCKET_URL=$NEXT_PUBLIC_SOCKET_URL NEXT_PUBLIC_SUPPORT_EMAIL=$NEXT_PUBLIC_SUPPORT_EMAIL NEXT_PUBLIC_GITHUB_URL=$NEXT_PUBLIC_GITHUB_URL NEXT_PUBLIC_PORTFOLIO_URL=$NEXT_PUBLIC_PORTFOLIO_URL NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:24-slim AS web
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 NEXT_TELEMETRY_DISABLED=1
COPY --from=build-web --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=build-web --chown=node:node /app/apps/web/.next/static apps/web/.next/static
COPY --from=build-web --chown=node:node /app/apps/web/public apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=4s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]

FROM deps AS api
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN mkdir -p /backups && chown node:node /backups
ENV NODE_ENV=production BACKUP_DIR=/backups
USER node
WORKDIR /app/apps/api
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=4s --start-period=20s CMD node -e "fetch('http://127.0.0.1:4000/api/v1/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--import", "tsx", "src/server.ts"]

# For hosts that run one container and give it a port, such as Vercel: brings the tables up to date, then starts.
# Uses the direct database address where there is one, because a pooled one can't hold the locks that keep nightly work to one server.
FROM api AS hosted
ENV AUTO_BACKUP=off
CMD ["sh", "-c", "export DATABASE_URL=\"${DATABASE_URL_UNPOOLED:-$DATABASE_URL}\" API_PORT=\"${PORT:-80}\"; node --import tsx src/db/migrate.ts && exec node --import tsx src/server.ts"]
