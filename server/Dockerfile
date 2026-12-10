# syntax=docker/dockerfile:1
FROM rust:1-slim AS build
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY server/ server/
COPY contracts/ contracts/
WORKDIR /src/server
RUN cargo build --release --locked -p eve-server

FROM debian:stable-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 eve
COPY --from=build /src/server/target/release/eve-server /usr/local/bin/eve-server
ARG BUILD_ID=dev
ARG APP_VERSION=
ENV BUILD_ID=${BUILD_ID} APP_VERSION=${APP_VERSION} BIND=0.0.0.0:8080
USER eve
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD ["eve-server", "--healthcheck"]
CMD ["eve-server"]
