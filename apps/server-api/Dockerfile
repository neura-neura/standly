FROM node:24-alpine
WORKDIR /app
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/server-api ./apps/server-api
COPY packages ./packages
RUN corepack enable && pnpm install --filter @standly/server-api... --frozen-lockfile=false
RUN pnpm --filter @standly/server-api build
CMD ["node", "apps/server-api/dist/apps/server-api/src/main.js"]
