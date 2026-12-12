# syntax=docker/dockerfile:1
FROM rust:1.100.1-slim-trixie AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY server/ server/
COPY contracts/ contracts/
WORKDIR /src/server
RUN cargo build --release --locked -p eve-server
# 图标生成器（TurtleTools，独立的 Cargo 工程），服务端按需调用它生成图标
RUN cargo build --release --locked --manifest-path vendor/turtletools/eveicongenerator/Cargo.toml

FROM debian:trixie-20261123-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 eve
COPY --from=build /src/server/target/release/eve-server /usr/local/bin/eve-server
COPY --from=build /src/server/vendor/turtletools/eveicongenerator/target/release/eveicongenerator /usr/local/bin/eveicongenerator
ARG BUILD_ID=dev
ARG APP_VERSION=
ENV BUILD_ID=${BUILD_ID} APP_VERSION=${APP_VERSION} BIND=0.0.0.0:8080
USER eve
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["eve-server", "--healthcheck"]
CMD ["eve-server"]
