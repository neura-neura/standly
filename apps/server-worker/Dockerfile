FROM node:24-alpine
WORKDIR /app
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/server-worker ./apps/server-worker
COPY packages ./packages
RUN corepack enable && pnpm install --filter @standly/server-worker... --frozen-lockfile=false
RUN pnpm --filter @standly/server-worker build
CMD ["node", "apps/server-worker/dist/main.js"]

