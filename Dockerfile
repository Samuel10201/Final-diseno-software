# Imagen única para todos los microservicios: SERVICIOS decide cuál corre en el contenedor.
FROM node:24-alpine AS portal
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm ci --omit=dev
COPY servicios/ ./servicios/
COPY --from=portal /app/web/dist ./web/dist
USER node
CMD ["node", "servicios/iniciar.ts"]
