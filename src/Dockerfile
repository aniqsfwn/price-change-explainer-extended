# Production image: built from the repository root (see docker-compose.yml). Node 24 LTS.
FROM node:24-slim AS build
WORKDIR /app
COPY src/package.json src/package-lock.json ./
RUN npm ci
COPY src/ ./
RUN npm run build && npm prune --omit=dev

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 \
    NUXT_DB_PATH=/data/app.sqlite NUXT_SAP_EXPORT_DIR=/data/sap-exports \
    NUXT_PROMPT_DIR=/app/prompts NUXT_SAMPLE_DIR=/app/sample_data
WORKDIR /app
COPY --from=build /app/.output ./.output
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/prompts ./prompts
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/package.json ./package.json
COPY sample_data ./sample_data
RUN mkdir -p /data /backups && chown -R node:node /data /backups
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
STOPSIGNAL SIGTERM
CMD ["node", ".output/server/index.mjs"]
