# ordio MCP server, streamable HTTP. Built by Cloud Build into
# us-east1-docker.pkg.dev/ordio-mop-app/ordio-api/ordio-mcp and run beside the
# API on the prod VM (ordio-api docker-compose.prod.yml, service `ordio-mcp`).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production ORDIO_MCP_TRANSPORT=http ORDIO_MCP_PORT=3100
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
USER node
EXPOSE 3100
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3100/health || exit 1
CMD ["node", "dist/index.js"]
