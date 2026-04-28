FROM node:24-alpine
WORKDIR /app
COPY package.json pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps/admin-web ./apps/admin-web
COPY packages ./packages
RUN corepack enable && pnpm install --filter @standly/admin-web... --frozen-lockfile=false
RUN pnpm --filter @standly/admin-web build
EXPOSE 4173
CMD ["pnpm", "--filter", "@standly/admin-web", "preview"]

