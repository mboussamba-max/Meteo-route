# Météo-Route — © IDEAL Consulting
# Image unique (interface + API) pour Render ou tout hébergeur Docker.
FROM node:24-alpine AS web
WORKDIR /web
COPY apps/web/package*.json ./
RUN npm ci
COPY apps/web ./
RUN npm run build

FROM node:24-alpine
WORKDIR /app
COPY apps/api/package*.json ./
RUN npm ci --omit=dev
COPY apps/api/src ./src
COPY --from=web /web/dist ./public
ENV NODE_ENV=production STATIC_DIR=./public DATA_DIR=/tmp/meteo-route ROUTER_ENGINE=osrm
EXPOSE 10000
USER node
CMD ["node", "src/server.js"]
