# ---- 构建阶段 ----
FROM node:22-alpine AS build
WORKDIR /app

# 先拷依赖清单，利用 Docker 层缓存（package.json 没变时 npm ci 不会重跑）
COPY package*.json ./
RUN npm ci

# 拷贝源码并构建
COPY . .

# 构建时需要访问外网下载 SDE 的 types 整表，生成 public/sde/index.json
RUN npm run sde:index

# 必须用绝对 base：vite.config.ts 里的 base 是 './'，nginx 下直接刷新 /type/587 这类
# 深链接时，index.html 里的 ./assets/... 会被解析成 /type/assets/...，被 try_files
# 回退成 HTML，导致白屏。Pages 构建时也会用 --base=/仓库名/ 覆盖，互不影响。
RUN npm run build -- -- --base=/

# ---- 运行阶段 ----
FROM nginx:alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://localhost/ || exit 1

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]