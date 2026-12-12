# ---- 构建阶段 ----
FROM node:26.15.0-alpine3.25 AS build
WORKDIR /app

# 先拷依赖清单，利用 Docker 层缓存（package.json 没变时 npm ci 不会重跑）
COPY package*.json ./
RUN npm ci

# 拷贝源码并构建
COPY . .

# 页脚的状态页链接（可选）：docker build --build-arg VITE_STATUS_URL=https://...
ARG VITE_STATUS_URL=
ENV VITE_STATUS_URL=$VITE_STATUS_URL

# 正式站用自己的 SSO client_id（公开值，PKCE 没有 secret），和 .env.production 里 Pages 备用站的不同。
# 留空则沿用 .env.production 的值；这里不用 ENV，免得空字符串盖掉文件里的值
ARG VITE_EVE_ESI_CLIENT_ID=

# 构建时需要访问外网下载 SDE 的 types 整表，生成 public/sde/index.json
RUN npm run sde:index

# 站点部署在根路径（vite.config.ts 默认 base 为 '/'）
RUN [ -n "$VITE_EVE_ESI_CLIENT_ID" ] || unset VITE_EVE_ESI_CLIENT_ID; npm run build

# ---- 运行阶段 ----
FROM nginx:1.30.9-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security.conf /etc/nginx/conf.d/security-headers.inc

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://localhost/ || exit 1

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]