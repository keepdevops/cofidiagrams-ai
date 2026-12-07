#!/usr/bin/env bash
# Export the images for an offline install into a single tarball.
# On the air-gapped host:  docker load -i plantuml-editor-images.tar
#
# Build first (only the images you'll use):
#   server mode:  docker compose --profile render-server build
#                 docker compose --profile render-server pull   # pull render image
#   bridge mode:  docker compose -f docker-compose.yml -f docker-compose.bridge.yml build
#
# Select what to bundle with MODE (server|bridge|both), LLM=1 for llama.cpp (the
# built-in agent) or MATRIX_SAFE_IMAGE for matrix-safe, and
# LEAN=1 for the Lean checker (build it first: docker compose --profile lean build lean).
set -euo pipefail

OUT="${OUT:-plantuml-editor-images.tar}"
MODE="${MODE:-both}"
RENDER_IMAGE="${RENDER_IMAGE:-plantuml/plantuml-server:jetty-v1.2026.6}"  # server mode only
MATRIX_SAFE_IMAGE="${MATRIX_SAFE_IMAGE:-}"                       # set to include matrix-safe
LLM="${LLM:-}"                                                   # 1 = include llama.cpp
LLAMA_IMAGE="${LLAMA_IMAGE:-ghcr.io/ggml-org/llama.cpp@sha256:fd349ea1bebb5b2eb1e31987260d955261d6c9f2d72bf7768d7922e76f0dcb1a}"
LLM_TAG="plantuml-editor-llm:local"  # a digest does not survive save/load; a tag does
LEAN="${LEAN:-}"                                                 # 1 = include the Lean checker
LEAN_IMAGE="${LEAN_IMAGE:-plantuml-editor-lean:local}"

IMAGES=(plantuml-editor-frontend:local)

case "$MODE" in
  server) IMAGES+=(plantuml-editor-bridge:local "$RENDER_IMAGE") ;;
  bridge) IMAGES+=(plantuml-editor-bridge-jar:local) ;;
  both)   IMAGES+=(plantuml-editor-bridge:local plantuml-editor-bridge-jar:local "$RENDER_IMAGE") ;;
  *) echo "ERROR: MODE must be server|bridge|both (got '$MODE')" >&2; exit 2 ;;
esac
[[ -n "$MATRIX_SAFE_IMAGE" ]] && IMAGES+=("$MATRIX_SAFE_IMAGE")
case "$LLM" in
  1)
    if [[ "$LLAMA_IMAGE" != "$LLM_TAG" ]]; then
      docker tag "$LLAMA_IMAGE" "$LLM_TAG" \
        || { echo "ERROR: llama.cpp image not found locally: docker pull $LLAMA_IMAGE" >&2; exit 1; }
    fi
    IMAGES+=("$LLM_TAG") ;;
  ""|0) ;;
  *) echo "ERROR: LLM must be 1 or empty (got '$LLM')" >&2; exit 2 ;;
esac
case "$LEAN" in
  1) IMAGES+=("$LEAN_IMAGE") ;;
  ""|0) ;;
  *) echo "ERROR: LEAN must be 1 or empty (got '$LEAN')" >&2; exit 2 ;;
esac

echo "Saving images (MODE=$MODE) -> $OUT"
for img in "${IMAGES[@]}"; do echo "  - $img"; done

# Fail loudly if an image is missing locally (don't silently skip).
for img in "${IMAGES[@]}"; do
  if ! docker image inspect "$img" >/dev/null 2>&1; then
    echo "ERROR: image not found locally: $img" >&2
    echo "Build/pull it first (docker compose build / docker compose pull)." >&2
    exit 1
  fi
done

docker save -o "$OUT" "${IMAGES[@]}"
echo "Done. Transfer $OUT to the air-gapped host and run: docker load -i $OUT"
echo
echo "Alternative for many hosts: push these tags to a local registry (registry:2)"
echo "seeded once, then 'docker compose pull' on each host instead of load."
