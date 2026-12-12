FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e AS base
FROM base AS download
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl zstd && rm -rf /var/lib/apt/lists/*
COPY --chmod=0555 linux/install.sh /install-lean

FROM download AS std-release
RUN /install-lean 4.19.0 /opt/lean && \
    find /opt/lean/lib/lean -type f ! -name '*.olean' ! -name '*.so' -delete

FROM base AS std
COPY --from=std-release --chmod=0555 /opt/lean/bin/lean /opt/lean/bin/lean
COPY --from=std-release --chmod=0555 /opt/lean/lib/lean/ /opt/lean/lib/lean/
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["/opt/lean/bin/lean","-j1","--stdin"]

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS node
FROM download AS setup
RUN apt-get update && apt-get install -y --no-install-recommends git && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY official/run.ts official/pins.ts official/targets.json official/SHA256SUMS verifier/official/
ENV PATH="/app/.data/mathlib/lean/bin:${PATH}" LEAN_NUM_THREADS=3 MATHLIB_CACHE_DIR=/app/.data/mathlib/cache
COPY --chmod=0555 linux/setup.sh /setup
CMD ["/setup"]
