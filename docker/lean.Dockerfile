# Lean checker service: a pinned Lean 4 toolchain + a stdlib Python HTTP wrapper
# (diagram_agent/lean/check_service.py). Opt-in via `--profile lean`; the bridge
# calls it for "Check with Lean". Everything is baked in at build time, so the
# image works offline (air-gap bundle) with no toolchain download at runtime.
# Build context is the repo root.

# --- Stage 1: install the full toolchain with elan ---------------------------
FROM debian:trixie-slim AS toolchain

# Keep in step with LEAN_TOOLCHAIN in .env.example and the CI install step.
ARG LEAN_TOOLCHAIN=leanprover/lean4:v4.36.0
ENV ELAN_HOME=/opt/elan

# elan only *records* the default toolchain and fetches it on first use, so it is
# installed explicitly: nothing may be downloaded at runtime (air-gap).
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && curl -sSf https://raw.githubusercontent.com/leanprover/elan/master/elan-init.sh -o /tmp/elan-init.sh \
 && sh /tmp/elan-init.sh -y --no-modify-path --default-toolchain "$LEAN_TOOLCHAIN" \
 && /opt/elan/bin/elan toolchain install "$LEAN_TOOLCHAIN"

# Keep only what checking a core-Lean file needs (~0.6 GB instead of ~3 GB): the
# `lean` binary, the shared libraries it links (see `ldd bin/lean`), and the `Init`
# library. Dropped: the compiler toolchain (clang, LLVM, static .a libs), Lake, the
# Lean/Std libraries (generated files import nothing), and .ilean editor indexes.
# A file that does `import Std` would fail loudly with "unknown module".
RUN set -eu; \
    src="$(dirname "$(dirname "$(/opt/elan/bin/elan which lean)")")"; \
    mkdir -p /opt/lean/bin /opt/lean/lib/lean; \
    cp "$src/bin/lean" /opt/lean/bin/; \
    for so in libInit_shared.so libleanshared.so libleanshared_1.so libleanshared_2.so; do \
      cp -L "$src/lib/lean/$so" /opt/lean/lib/lean/; \
    done; \
    cp -r "$src/lib/lean/Init" /opt/lean/lib/lean/; \
    cp "$src"/lib/lean/Init.olean* /opt/lean/lib/lean/; \
    find /opt/lean -name '*.ilean' -delete; \
    cp "$src/LICENSE" /opt/lean/; \
    /opt/lean/bin/lean --version

# --- Stage 2: runtime ----------------------------------------------------------
FROM python:3.12-slim

COPY --from=toolchain /opt/lean /opt/lean
RUN ln -s /opt/lean/bin/lean /usr/local/bin/lean \
 && lean --version \
 && useradd --create-home --uid 10001 lean

WORKDIR /app
COPY diagram_agent/lean/check_service.py ./check_service.py
USER lean

ENV HOST=0.0.0.0 \
    PORT=8780 \
    LEAN=/usr/local/bin/lean \
    PYTHONUNBUFFERED=1

EXPOSE 8780

HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request,os,sys; \
sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:'+os.environ.get('PORT','8780')+'/health',timeout=8).status==200 else 1)"

CMD ["python", "check_service.py"]
