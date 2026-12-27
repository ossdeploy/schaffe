# Schaffe: API, web app and MCP in one image. `migrate` runs the database migrations, the default command the server.
FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
ENV CI=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages packages
# --ignore-scripts skips the root postinstall; the build below covers it
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild esbuild
RUN pnpm --filter @schaffe/shared build \
 && pnpm --filter @schaffe/mcp --filter @schaffe/backend --filter @schaffe/frontend build
RUN pnpm --filter @schaffe/backend --prod --ignore-scripts deploy --legacy /out/backend \
 && pnpm --filter @schaffe/db --prod --ignore-scripts deploy --legacy /out/db

FROM node:24-alpine
WORKDIR /app
COPY --from=build /out/backend backend
COPY --from=build /out/db db
COPY --from=build /app/packages/frontend/dist frontend
RUN printf '#!/bin/sh\ncd /app/db && exec node --import tsx src/cli.ts migrate:deploy\n' > /usr/local/bin/migrate \
 && chmod 755 /usr/local/bin/migrate
ENV NODE_ENV=production HOST=0.0.0.0 PORT=6743 FRONTEND_DIR=/app/frontend AUTH_MODE=oidc
EXPOSE 6743
USER 1000:1000
CMD ["node", "backend/dist/index.js"]
