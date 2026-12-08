# Production Container for CHALO Shuttle Prototype & Route Engine
FROM node:22-slim

WORKDIR /app

# Install dependencies without requiring C++ toolchain (server/db.js uses Node 22 built-in node:sqlite if native prebuild is absent)
COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts

COPY index.html admin.html vite.config.js ./
COPY src ./src
COPY public ./public
COPY server ./server

# Build production SPA assets and prune dev dependencies
RUN npm run build && npm prune --omit=dev --ignore-scripts && mkdir -p /app/data

ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
