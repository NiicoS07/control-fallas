FROM node:20-alpine

WORKDIR /app

COPY apps/websocket/package.json ./

RUN npm install --omit=dev

COPY prisma ./prisma
RUN npx prisma generate --schema prisma/schema.prisma

COPY apps/websocket/src ./src

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 wsuser \
 && chown -R wsuser:nodejs /app

USER wsuser

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3001/readyz || exit 1

CMD ["node", "src/index.js"]
