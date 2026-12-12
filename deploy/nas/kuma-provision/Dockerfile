FROM node:26.15.0-alpine3.24
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY provision.mjs lib.mjs monitors.json ./
USER node
CMD ["node", "provision.mjs"]
