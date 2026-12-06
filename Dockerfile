# ---------- 1) dependências (com ferramentas de compilação, caso o binário pronto não exista) ----------
FROM node:22-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# ---------- 2) imagem final ----------
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    TZ=America/Sao_Paulo \
    HOST=0.0.0.0 PORT=3000 \
    DATA_DIR=/app/data UPLOADS_DIR=/app/uploads BACKUP_DIR=/app/backups
WORKDIR /app
RUN mkdir -p /app/data /app/uploads /app/backups && chown node:node /app /app/data /app/uploads /app/backups
USER node
COPY --chown=node:node --from=deps /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server
COPY --chown=node:node public ./public
COPY --chown=node:node scripts ./scripts
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/admin/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
