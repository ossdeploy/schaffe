# Schaffe: API, web app and MCP in one image. `migrate` runs the database migrations, the default command the server.
# The build runs on this machine's own processor and only fetches packages for the other one: Node is unreliable under emulation.
FROM --platform=$BUILDPLATFORM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
ENV CI=1
COPY CHANGELOG.md package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json tsconfig.json ./
COPY packages packages
# --ignore-scripts skips the root postinstall; the build below covers it
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm rebuild esbuild
RUN pnpm --filter @schaffe/shared build \
 && pnpm --filter @schaffe/mcp --filter @schaffe/backend --filter @schaffe/frontend build
ARG TARGETARCH
RUN cpu=$(echo "$TARGETARCH" | sed s/amd64/x64/) \
 && pnpm --filter @schaffe/backend --prod --ignore-scripts --os=linux --libc=musl --cpu="$cpu" deploy --legacy /out/backend \
 && pnpm --filter @schaffe/db --prod --ignore-scripts --os=linux --libc=musl --cpu="$cpu" deploy --legacy /out/db
RUN printf '#!/bin/sh\ncd /app/db && exec node --import tsx src/cli.ts migrate:deploy\n' > /out/migrate \
 && chmod 755 /out/migrate

FROM node:24-alpine
WORKDIR /app
COPY --from=build /out/backend backend
COPY --from=build /out/db db
COPY --from=build /app/packages/frontend/dist frontend
COPY --from=build /out/migrate /usr/local/bin/migrate
ENV NODE_ENV=production HOST=0.0.0.0 PORT=6743 FRONTEND_DIR=/app/frontend AUTH_MODE=oidc
EXPOSE 6743
USER 1000:1000
CMD ["node", "backend/dist/index.js"]
