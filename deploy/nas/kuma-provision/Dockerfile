FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY provision.mjs lib.mjs monitors.json ./
USER node
CMD ["node", "provision.mjs"]
