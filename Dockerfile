FROM node:22-bookworm-slim AS frontend-build
WORKDIR /frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY shared ./shared
COPY config ./config
COPY backend ./backend
COPY gateway ./gateway
COPY devices ./devices
RUN mkdir -p /data /device-data && chown -R node:node /data /device-data
USER node
CMD ["node", "backend/server.js"]

FROM runtime AS setup
USER root
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY scripts/setup.js ./scripts/setup.js
CMD ["node", "scripts/setup.js"]

FROM runtime AS backend
COPY --from=frontend-build /frontend/dist ./frontend/dist
EXPOSE 3000

