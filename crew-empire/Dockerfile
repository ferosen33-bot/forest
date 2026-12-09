# Crew Empire: Solara Bay – Spiel + Mehrspieler-Server in einem Container
#   docker build -t crew-empire .
#   docker run -p 8080:8080 crew-empire      → http://localhost:8080
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY server/server.mjs ./
COPY --from=build /app/dist /app/dist
ENV PORT=8080 NODE_ENV=production
EXPOSE 8080
USER node
CMD ["node", "server.mjs"]
