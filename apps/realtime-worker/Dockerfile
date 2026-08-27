FROM node:20-alpine

WORKDIR /app

COPY apps/realtime-worker/package.json ./

RUN npm install --omit=dev

COPY prisma ./prisma
RUN npx prisma generate --schema prisma/schema.prisma

COPY apps/realtime-worker/src ./src

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 workeruser \
 && chown -R workeruser:nodejs /app

USER workeruser

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3001/readyz || exit 1

CMD ["node", "src/index.js"]
