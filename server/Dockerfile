# syntax=docker/dockerfile:1
# 构建上下文是仓库根目录：docker build -f server/Dockerfile .
# 依赖层用 cargo-chef 单独缓存：只有 Cargo.toml / Cargo.lock 变了才重新编译依赖。
# 不用 RUN --mount=type=cache：那种缓存不会写进 cache-to: type=gha，CI 上每次都是冷的。
FROM rust:1.100.1-slim-trixie AS chef
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/* \
 && cargo install cargo-chef --locked
WORKDIR /src/server

FROM chef AS planner
COPY server/ /src/server/
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS deps
COPY --from=planner /src/server/recipe.json recipe.json
RUN cargo chef cook --release --locked -p eve-server --recipe-path recipe.json

FROM deps AS build
COPY server/ /src/server/
COPY contracts/ /src/contracts/
RUN cargo build --release --locked -p eve-server

# 图标生成器（TurtleTools，独立的 Cargo 工程，依赖都是 vendor 内的 path 依赖），服务端按需调用它生成图标。
# 单独一层：没改 server/vendor/turtletools/ 时命中缓存。
FROM rust:1.100.1-slim-trixie AS icongen
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src/server/vendor/turtletools
COPY server/vendor/turtletools/ ./
RUN cargo build --release --locked --manifest-path eveicongenerator/Cargo.toml

FROM debian:trixie-20261123-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 eve
COPY --from=build /src/server/target/release/eve-server /usr/local/bin/eve-server
COPY --from=icongen /src/server/vendor/turtletools/eveicongenerator/target/release/eveicongenerator /usr/local/bin/eveicongenerator
ARG BUILD_ID=dev
ARG APP_VERSION=
ENV BUILD_ID=${BUILD_ID} APP_VERSION=${APP_VERSION} BIND=0.0.0.0:8080
USER eve
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["eve-server", "--healthcheck"]
CMD ["eve-server"]
