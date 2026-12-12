# ---- 构建阶段 ----
FROM node:26.15.0-alpine3.25 AS build
WORKDIR /app

# 先拷依赖清单，利用 Docker 层缓存（package.json 没变时 npm ci 不会重跑）
COPY package*.json ./
RUN npm ci

# 拷贝源码并构建
COPY . .

# 页脚的状态页链接的构建时默认值（可选）：docker build --build-arg VITE_STATUS_URL=https://...
# 部署时用环境变量 EVE_STATUS_URL 覆盖，不用重建镜像（见 deploy/web/runtime-config.sh）
ARG VITE_STATUS_URL=
ENV VITE_STATUS_URL=$VITE_STATUS_URL

# 构建时需要访问外网下载 SDE 的 types 整表，生成 public/sde/index.json
RUN npm run sde:index

# 站点部署在根路径（vite.config.ts 默认 base 为 '/'）
RUN npm run build

# ---- 运行阶段 ----
FROM nginx:1.30.9-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security.conf /etc/nginx/conf.d/security-headers.inc
# 运行时配置：nginx 官方入口启动时执行 /docker-entrypoint.d/*.sh，按 EVE_* 环境变量生成 /config.js 并补 CSP；
# 一个都没设就什么都不改，用构建时的默认值
COPY deploy/web/runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
RUN chmod 755 /docker-entrypoint.d/40-runtime-config.sh

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://localhost/ || exit 1

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]