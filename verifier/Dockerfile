# Build with a Linux Lean distribution (not the repository) as context.
ARG PROOFSWARM_DEBIAN_REGISTRY=docker.io/library
FROM ${PROOFSWARM_DEBIAN_REGISTRY}/debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
COPY --chmod=0555 bin/lean /opt/lean/bin/lean
COPY --chmod=0555 lib/lean/ /opt/lean/lib/lean/
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["/opt/lean/bin/lean","-j1","--stdin"]
