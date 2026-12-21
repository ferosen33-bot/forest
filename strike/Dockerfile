# PROJECT STRIKE – Gameserver-Image (liefert REST-API, WebSocket-Räume und den gebauten Web-Client aus).
# Bauen:   docker build -t project-strike .
# Starten: siehe deploy/docker-compose.yml (PostgreSQL, Migration, Server, coturn, optional Caddy)

FROM node:22-bookworm-slim AS build
# git: package-lock enthält eine GitHub-Abhängigkeit (uWebSockets.js, Peer von Colyseus); per HTTPS statt SSH holen
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/* \
  && git config --global url."https://github.com/".insteadOf ssh://git@github.com/
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN npm ci --include=dev --no-audit --no-fund
COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
# Typprüfung aller Pakete + Client-Build nach apps/web/dist
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
# tsx (Laufzeit) ist eine devDependency – daher die vollständigen node_modules aus der Build-Stufe übernehmen
COPY --from=build /app /app
RUN chown -R node:node /app
USER node
EXPOSE 2567
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||2567)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["npm", "start"]
