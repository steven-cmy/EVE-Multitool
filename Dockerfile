# ---- 构建阶段 ----
FROM node:26.15.1-alpine3.25 AS build
WORKDIR /app

# 先拷依赖清单，利用 Docker 层缓存（package.json 没变时 npm ci 不会重跑）
COPY package*.json ./
RUN npm ci

# 拷贝源码并构建
COPY . .

# 状态页链接、client_id 等站点配置不在构建时传入：部署时用 EVE_STATUS_URL 等环境变量设置（见 deploy/web/runtime-config.sh）

# 构建时需要访问外网下载 SDE 的 types 整表，生成 public/sde/index.json
RUN npm run sde:index

# 站点部署在根路径（vite.config.ts 默认 base 为 '/'）
RUN npm run build

# ---- 运行阶段 ----
FROM nginx:1.31.11-alpine
LABEL org.opencontainers.image.licenses="GPL-3.0-only" \
      org.opencontainers.image.source="https://github.com/steven-cmy/EVE-Multitool"
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY nginx-security.conf /etc/nginx/conf.d/security-headers.inc
# 链接预览用的后端地址：默认空，runtime-config.sh 按环境变量重写
RUN printf 'set $og_backend "";\n' > /etc/nginx/conf.d/og-backend.inc
# 运行时配置：nginx 官方入口启动时执行 /docker-entrypoint.d/*.sh，按 EVE_* 环境变量生成 /config.js 并补 CSP；
# 一个都没设就什么都不改，用构建时的默认值
COPY deploy/web/runtime-config.sh /docker-entrypoint.d/40-runtime-config.sh
RUN chmod 755 /docker-entrypoint.d/40-runtime-config.sh

# 用 127.0.0.1 而不是 localhost：容器里 /etc/hosts 把 localhost 先解析成 ::1 时（比如 Unraid 的 Docker），
# busybox wget 只试第一个地址，而 nginx 只监听 IPv4，会一直 Connection refused
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]