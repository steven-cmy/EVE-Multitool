FROM node:26.15.1-alpine3.24
LABEL org.opencontainers.image.licenses="GPL-3.0-only" \
      org.opencontainers.image.source="https://github.com/steven-cmy/EVE-Multitool"
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY provision.mjs lib.mjs monitors.json ./
USER node
CMD ["node", "provision.mjs"]
