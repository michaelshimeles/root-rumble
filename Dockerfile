# The whole game on one port. See server/README.md.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json vite.config.ts index.html ./
COPY src src
COPY server server
RUN npx vite build && npx vite build --config server/vite.config.ts

FROM node:24-slim
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0 DIST=/app/dist
WORKDIR /app
COPY --from=build /app/dist dist
COPY --from=build /app/dist-server/server.mjs server.mjs
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "server.mjs"]
