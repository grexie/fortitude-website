# syntax=docker/dockerfile:1
# Multi-stage Solid build producing a single self-booting `fortitude-website` executable.

FROM rust:1.86.0-bookworm AS builder

WORKDIR /src
RUN rustup target add wasm32-wasip2

# Expects `solid` CLI installed in builder (pinned to reviewed commit SHA)
ARG SOLID_REPO=https://github.com/grexie/solid.git
ARG SOLID_REV=086f3b6ce655b910c2c2c1784c76ad8674d36125
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    cargo install --git "$SOLID_REPO" --rev "$SOLID_REV" --locked solid-cli

COPY Cargo.toml Cargo.lock solid.toml build.rs release.json build.sh ./
COPY src ./src
COPY render ./render
COPY public ./public

RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    bash ./build.sh && \
    mkdir -p /out && \
    cp /src/dist/fortitude-website /out/fortitude-website && \
    chmod 0755 /out/fortitude-website

FROM debian:bookworm-20250407-slim
RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates curl && \
    rm -rf /var/lib/apt/lists/* && \
    useradd --uid 65532 --no-create-home --shell /usr/sbin/nologin solid

COPY --from=builder /out/fortitude-website /usr/local/bin/fortitude-website

USER 65532:65532
ENV PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/healthz || exit 1

ENTRYPOINT ["/usr/local/bin/fortitude-website"]
