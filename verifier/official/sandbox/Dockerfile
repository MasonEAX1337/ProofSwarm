ARG PROOFSWARM_DEBIAN_REGISTRY=docker.io/library
FROM ${PROOFSWARM_DEBIAN_REGISTRY}/debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
RUN apt-get update && apt-get install -y --no-install-recommends git python3 && apt-get clean
COPY --chmod=0555 run.sh /check
ENV PATH="/opt/lean/bin:${PATH}" HOME=/tmp LC_ALL=C.UTF-8 LEAN_NUM_THREADS=2
USER 65534:65534
WORKDIR /tmp
ENTRYPOINT ["/check"]
