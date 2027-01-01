#!/usr/bin/env bash
# cofidiagrams-ai one-shot installer.
# Installs prerequisites, downloads the arch-matched release bundle, loads
# images, starts the editor, and waits until http://127.0.0.1:8088/ answers.
#
#   curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash
#   curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --yes
#   ./install.sh --version 1.1.0
#   ./install.sh --uninstall
#
# Environment:
#   COFIDIAGRAMS_REPO     GitHub owner/name (default: keepdevops/cofidiagrams-ai)
#   COFIDIAGRAMS_VERSION  Pin a release version (same as --version)
#   COFIDIAGRAMS_HOME     Install root (default: ~/.cofidiagrams-ai)
#   BIN_DIR               Symlink directory (default: ~/.local/bin)
#   WEB_PORT              Editor port (default: 8088)
#   GITHUB_API / GITHUB_HOST

set -euo pipefail

INSTALLER_VERSION="1.1.0"
PRODUCT_NAME="cofidiagrams-ai"
ENTRY_POINTS="cofidiagrams-up cofidiagrams-down"
RELEASE_ASSET_SUFFIX="airgap-bridge"

COFIDIAGRAMS_REPO="${COFIDIAGRAMS_REPO:-keepdevops/cofidiagrams-ai}"
COFIDIAGRAMS_HOME="${COFIDIAGRAMS_HOME:-${HOME}/.cofidiagrams-ai}"
BIN_DIR="${BIN_DIR:-${HOME}/.local/bin}"
WEB_PORT="${WEB_PORT:-8088}"
GITHUB_API="${GITHUB_API:-https://api.github.com}"
GITHUB_HOST="${GITHUB_HOST:-https://github.com}"

ASSUME_YES=0
DO_UNINSTALL=0
PINNED_VERSION="${COFIDIAGRAMS_VERSION:-}"
PRINT_INSTALLER_VERSION=0

OS_FAMILY=""
HOST_ARCH=""
DOCKER_ARCH=""
PLATFORM_LABEL=""
DOCKER=(docker)

info()  { printf '%s\n' "-> $*"; }
ok()    { printf '%s\n' "OK $*"; }
warn()  { printf '%s\n' "! $*" >&2; }
die()   { printf '%s\n' "ERROR: $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
cofidiagrams-ai installer

One command installs Docker if needed, downloads the release bundle for this
machine, loads images, and starts the editor on http://127.0.0.1:8088/

Usage:
  install.sh [--yes] [--version <tag>]
  install.sh --uninstall [--yes]
  install.sh --version
  install.sh -h | --help

Options:
  --yes               Non-interactive; auto-confirm prerequisite installs (sudo/brew)
  --version <tag>     Install a specific release (1.1.0 or v1.1.0)
  --version           With no argument: print this installer version
  --uninstall         Stop the stack, remove install dir and helper symlinks
  -h, --help          Show this help

Environment:
  COFIDIAGRAMS_REPO     GitHub repo (default: keepdevops/cofidiagrams-ai)
  COFIDIAGRAMS_VERSION  Pin a release version
  COFIDIAGRAMS_HOME     Install root (default: ~/.cofidiagrams-ai)
  BIN_DIR               Symlink directory (default: ~/.local/bin)
  WEB_PORT              Published editor port (default: 8088)
EOF
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "Required command not found: $1"
}

is_on_path() {
  case ":${PATH}:" in
    *:"$1":*) return 0 ;;
    *)        return 1 ;;
  esac
}

confirm() {
  local prompt="$1"
  local reply
  if [ "$ASSUME_YES" -eq 1 ]; then
    info "Auto-confirm (--yes): ${prompt}"
    return 0
  fi
  if [ ! -t 0 ]; then
    die "Refusing to install prerequisites without a TTY. Re-run with --yes, or:
  curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --yes"
  fi
  printf '%s [y/N] ' "$prompt"
  read -r reply || true
  case "$reply" in
    y|Y|yes|YES) return 0 ;;
    *) die "Aborted. Re-run with --yes to auto-confirm." ;;
  esac
}

have_sudo() {
  command -v sudo >/dev/null 2>&1 || return 1
  if [ "$(id -u)" -eq 0 ]; then
    return 0
  fi
  sudo -n true 2>/dev/null || sudo -v 2>/dev/null
}

run_root() {
  if [ "$(id -u)" -eq 0 ]; then
    "$@"
  else
    have_sudo || die "sudo is required to install system packages / Docker."
    sudo "$@"
  fi
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --yes|-y)
      ASSUME_YES=1
      shift
      ;;
    --uninstall)
      DO_UNINSTALL=1
      shift
      ;;
    --version)
      if [ "$#" -ge 2 ] && [ "${2#-}" = "$2" ] && [ -n "${2:-}" ]; then
        PINNED_VERSION="$2"
        shift 2
      else
        PRINT_INSTALLER_VERSION=1
        shift
      fi
      ;;
    --version=*)
      PINNED_VERSION="${1#--version=}"
      if [ -z "$PINNED_VERSION" ]; then
        PRINT_INSTALLER_VERSION=1
      fi
      shift
      ;;
    *)
      die "Unknown option: $1 (try --help)"
      ;;
  esac
done

if [ "$PRINT_INSTALLER_VERSION" -eq 1 ]; then
  printf 'cofidiagrams-ai-installer %s\n' "$INSTALLER_VERSION"
  exit 0
fi

detect_platform() {
  local os arch
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  arch="$(uname -m)"

  case "$os" in
    linux)  OS_FAMILY="linux" ;;
    darwin) OS_FAMILY="macos" ;;
    *)
      die "Unsupported OS: $(uname -s). Supported: Linux (x86_64/arm64), macOS (arm64/x86_64)."
      ;;
  esac

  case "$arch" in
    x86_64|amd64)
      HOST_ARCH="x86_64"
      DOCKER_ARCH="amd64"
      ;;
    arm64|aarch64)
      HOST_ARCH="arm64"
      DOCKER_ARCH="arm64"
      ;;
    *)
      die "Unsupported architecture: $(uname -m).
Supported release bundles: linux/amd64 and linux/arm64
(macOS arm64 uses the linux/arm64 bundle; macOS x86_64 uses linux/amd64)."
      ;;
  esac

  PLATFORM_LABEL="${OS_FAMILY}-${HOST_ARCH}"
}

# Prefer plain docker; on Linux, fall back to sudo docker when the daemon requires it.
# macOS (Desktop / Colima) does not use sudo docker.
configure_docker_cmd() {
  DOCKER=(docker)
  if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
    return 0
  fi
  if [ "${OS_FAMILY:-}" = "macos" ]; then
    return 1
  fi
  if command -v sudo >/dev/null 2>&1 && sudo docker info >/dev/null 2>&1; then
    DOCKER=(sudo docker)
    warn "Using 'sudo docker' (user is not in the docker group for this session)."
    return 0
  fi
  return 1
}

docker_bin() {
  "${DOCKER[@]}" "$@"
}

ensure_curl_tar_linux() {
  local missing=()
  command -v curl >/dev/null 2>&1 || missing+=(curl)
  command -v tar >/dev/null 2>&1 || missing+=(tar)
  if [ "${#missing[@]}" -eq 0 ]; then
    return 0
  fi
  confirm "Install missing tools via apt (${missing[*]})?"
  if command -v apt-get >/dev/null 2>&1; then
    run_root apt-get update -y
    run_root apt-get install -y "${missing[@]}"
  elif command -v dnf >/dev/null 2>&1; then
    run_root dnf install -y "${missing[@]}"
  elif command -v yum >/dev/null 2>&1; then
    run_root yum install -y "${missing[@]}"
  else
    die "Need ${missing[*]} but no apt/dnf/yum found."
  fi
}

install_docker_linux() {
  if configure_docker_cmd && docker_bin compose version >/dev/null 2>&1; then
    ok "Docker Engine + Compose already available"
    return 0
  fi

  confirm "Install Docker Engine + Compose v2 on this Linux host (uses sudo)?"

  if ! command -v curl >/dev/null 2>&1; then
    ensure_curl_tar_linux
  fi

  info "Installing Docker via get.docker.com"
  curl -fsSL https://get.docker.com | run_root sh

  if command -v systemctl >/dev/null 2>&1; then
    run_root systemctl enable --now docker 2>/dev/null || run_root systemctl start docker 2>/dev/null || true
  elif command -v service >/dev/null 2>&1; then
    run_root service docker start 2>/dev/null || true
  fi

  # Containers / hosts where systemd cannot manage docker: start dockerd directly.
  if [ ! -S /var/run/docker.sock ]; then
    info "Starting dockerd in the background"
    run_root sh -c 'dockerd --host=unix:///var/run/docker.sock >/tmp/cofidiagrams-dockerd.log 2>&1 &'
    sleep 3
  fi

  if [ "$(id -u)" -ne 0 ]; then
    if getent group docker >/dev/null 2>&1; then
      run_root usermod -aG docker "$USER" 2>/dev/null || true
      info "Added ${USER} to the docker group (new shells pick this up automatically)."
    fi
  fi

  # Wait for the socket
  local i=0
  while [ "$i" -lt 45 ]; do
    if [ -S /var/run/docker.sock ] && configure_docker_cmd; then
      break
    fi
    # Retry launching dockerd if the socket never appeared (systemd-less hosts).
    if [ ! -S /var/run/docker.sock ] && [ "$i" -eq 5 ]; then
      info "Retrying dockerd start"
      run_root sh -c 'dockerd --host=unix:///var/run/docker.sock >/tmp/cofidiagrams-dockerd.log 2>&1 &'
    fi
    i=$((i + 1))
    sleep 1
  done

  configure_docker_cmd || die "Docker installed but the daemon is not reachable.
Check: systemctl status docker
Or: dockerd logs in /tmp/cofidiagrams-dockerd.log"
  if ! docker_bin compose version >/dev/null 2>&1; then
    warn "Compose plugin missing; installing docker-compose-plugin if possible"
    if command -v apt-get >/dev/null 2>&1; then
      run_root apt-get install -y docker-compose-plugin 2>/dev/null || true
    fi
  fi
  docker_bin compose version >/dev/null 2>&1 || \
    die "Docker Compose v2 is required (docker compose)."
  ok "Docker Engine + Compose ready"
}

brew_is_writable() {
  command -v brew >/dev/null 2>&1 || return 1
  local prefix
  prefix="$(brew --prefix 2>/dev/null)" || return 1
  [ -n "$prefix" ] && [ -w "$prefix" ]
}

macos_docker_missing_message() {
  cat <<'EOF'
ERROR: Docker is not available on this Mac, and Homebrew cannot install it
(the Homebrew prefix is missing or not writable by your user).

Install one of these, then re-run this installer:

  Docker Desktop:  https://www.docker.com/products/docker-desktop/
  Colima:          https://github.com/abiosoft/colima#installation

If Docker Desktop or Colima is already installed, open/start it so
`docker` works, then re-run:
  curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash
EOF
}

try_start_existing_macos_docker() {
  # Reuse tools already on PATH; do not install anything here.
  if configure_docker_cmd && docker_bin compose version >/dev/null 2>&1; then
    return 0
  fi

  if command -v colima >/dev/null 2>&1; then
    info "Starting existing Colima"
    if colima start; then
      configure_docker_cmd && docker_bin compose version >/dev/null 2>&1 && return 0
    fi
  fi

  # Docker CLI present but daemon down (typical before opening Desktop).
  if command -v docker >/dev/null 2>&1; then
    local i=0
    info "Waiting briefly for an existing Docker daemon (Desktop / Colima)"
    while [ "$i" -lt 15 ]; do
      if configure_docker_cmd && docker_bin compose version >/dev/null 2>&1; then
        return 0
      fi
      i=$((i + 1))
      sleep 1
    done
  fi
  return 1
}

install_docker_via_writable_brew() {
  confirm "Install Docker CLI + Colima via Homebrew?"

  brew list --versions docker >/dev/null 2>&1 || brew install docker
  if ! docker compose version >/dev/null 2>&1; then
    brew list --versions docker-compose >/dev/null 2>&1 || brew install docker-compose
  fi
  brew list --versions colima >/dev/null 2>&1 || brew install colima

  if ! docker info >/dev/null 2>&1; then
    info "Starting Colima"
    colima start
  fi
}

install_docker_macos() {
  if try_start_existing_macos_docker; then
    ok "Docker already available (Desktop or Colima)"
    return 0
  fi

  if brew_is_writable; then
    install_docker_via_writable_brew
    configure_docker_cmd || die "Docker is still unavailable after Colima start.
Open Docker Desktop, or run: colima start"
    docker_bin compose version >/dev/null 2>&1 || \
      die "Docker Compose v2 is required (docker compose)."
    ok "Docker ready on macOS"
    return 0
  fi

  # Homebrew missing or owned by another user: do not run brew install.
  macos_docker_missing_message >&2
  exit 1
}

ensure_prerequisites() {
  case "$OS_FAMILY" in
    linux)
      ensure_curl_tar_linux
      install_docker_linux
      ;;
    macos)
      need_cmd curl
      need_cmd tar
      install_docker_macos
      ;;
  esac
  need_cmd curl
  need_cmd tar
  configure_docker_cmd || die "docker is required"
  docker_bin compose version >/dev/null 2>&1 || die "docker compose (v2) is required"
}

# Prints: VERSION\tTAG
resolve_release() {
  need_cmd curl
  need_cmd sed

  local api_url json tag version
  if [ -n "$PINNED_VERSION" ]; then
    case "$PINNED_VERSION" in
      v*) tag="$PINNED_VERSION"; version="${PINNED_VERSION#v}" ;;
      *)  version="$PINNED_VERSION"; tag="v${PINNED_VERSION}" ;;
    esac
    api_url="${GITHUB_API}/repos/${COFIDIAGRAMS_REPO}/releases/tags/${tag}"
    if ! json="$(github_api_get "$api_url" 2>/dev/null)"; then
      api_url="${GITHUB_API}/repos/${COFIDIAGRAMS_REPO}/releases/tags/${PINNED_VERSION}"
      json="$(github_api_get "$api_url" 2>/dev/null)" || \
        die "No GitHub Release found for ${PINNED_VERSION} in ${COFIDIAGRAMS_REPO}.
(Repo: ${GITHUB_HOST}/${COFIDIAGRAMS_REPO}/releases)"
    fi
    tag="$(printf '%s' "$json" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
    [ -n "$tag" ] || die "Could not parse tag_name for release ${PINNED_VERSION}."
    case "$tag" in
      v*) version="${tag#v}" ;;
      *)  version="$tag" ;;
    esac
  else
    api_url="${GITHUB_API}/repos/${COFIDIAGRAMS_REPO}/releases/latest"
    if ! json="$(github_api_get "$api_url" 2>/dev/null)"; then
      die "No GitHub Release found for ${COFIDIAGRAMS_REPO} yet.
Publish v<version> with arch bundles, then re-run.
(Repo: ${GITHUB_HOST}/${COFIDIAGRAMS_REPO}/releases)"
    fi
    tag="$(printf '%s' "$json" | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
    [ -n "$tag" ] || die "Could not parse latest release tag from ${COFIDIAGRAMS_REPO}."
    case "$tag" in
      v*) version="${tag#v}" ;;
      *)  version="$tag" ;;
    esac
  fi

  printf '%s\t%s\n' "$version" "$tag"
}

download_url_candidates() {
  local version="$1" tag="$2" name="$3"
  printf '%s/%s/releases/download/%s/%s\n' "$GITHUB_HOST" "$COFIDIAGRAMS_REPO" "$tag" "$name"
  if [ "$tag" != "v${version}" ]; then
    printf '%s/%s/releases/download/v%s/%s\n' "$GITHUB_HOST" "$COFIDIAGRAMS_REPO" "$version" "$name"
  fi
  if [ "$tag" != "$version" ]; then
    printf '%s/%s/releases/download/%s/%s\n' "$GITHUB_HOST" "$COFIDIAGRAMS_REPO" "$version" "$name"
  fi
}

curl_github() {
  # Prefer an explicit token so CI / repeated installs avoid anonymous rate limits.
  local token="${GITHUB_TOKEN:-${GH_TOKEN:-}}"
  if [ -n "$token" ]; then
    curl -fsSL \
      -H "Authorization: Bearer ${token}" \
      -H "Accept: application/vnd.github+json" \
      "$@"
  else
    curl -fsSL "$@"
  fi
}

github_api_get() {
  local url="$1"
  curl_github "$url"
}

fetch_to() {
  local dest="$1"
  shift
  local url
  for url in "$@"; do
    if curl_github "$url" -o "$dest"; then
      return 0
    fi
  done
  return 1
}

file_sha256() {
  local path="$1"
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$path" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$path" | awk '{print $1}'
  else
    die "Need sha256sum or shasum to verify the download."
  fi
}

verify_sha256() {
  local sums_file="$1"
  local archive_name="$2"
  local archive_path="$3"
  local expected actual

  need_cmd awk
  expected="$(awk -v f="$archive_name" '
    $2 == f || $2 == ("*" f) || $2 == ("./" f) { print $1; exit }
  ' "$sums_file")"
  [ -n "$expected" ] || die "No SHA256 entry for ${archive_name} in SHA256SUMS.
This architecture may not be published for this release."

  actual="$(file_sha256 "$archive_path")"
  if [ "$actual" != "$expected" ]; then
    die "Checksum mismatch for ${archive_name}.
  expected: ${expected}
  actual:   ${actual}"
  fi
  ok "Checksum verified (${archive_name})"
}

unpack_archive() {
  local archive_path="$1"
  local dest_dir="$2"
  local stage top_count top_name

  stage="$(mktemp -d "${TMPDIR:-/tmp}/cofidiagrams-unpack.XXXXXX")"
  tar -xzf "$archive_path" -C "$stage"

  top_count=0
  top_name=""
  for entry in "$stage"/*; do
    [ -e "$entry" ] || continue
    top_count=$((top_count + 1))
    top_name="$(basename "$entry")"
  done

  rm -rf "$dest_dir"
  mkdir -p "$dest_dir"
  if [ "$top_count" -eq 1 ] && [ -d "${stage}/${top_name}" ]; then
    tar -xzf "$archive_path" -C "$dest_dir" --strip-components=1
  else
    tar -xzf "$archive_path" -C "$dest_dir"
  fi
  rm -rf "$stage"
}

write_runtime_env() {
  local dest_dir="$1"
  local env_file="${dest_dir}/.env"
  if [ -f "$env_file" ]; then
    if grep -q '^WEB_PORT=' "$env_file" 2>/dev/null; then
      # shellcheck disable=SC2016
      if command -v sed >/dev/null 2>&1; then
        sed -i.bak -e "s/^WEB_PORT=.*/WEB_PORT=${WEB_PORT}/" "$env_file" 2>/dev/null || \
          sed -i '' -e "s/^WEB_PORT=.*/WEB_PORT=${WEB_PORT}/" "$env_file"
        rm -f "${env_file}.bak"
      fi
    else
      printf '\nWEB_PORT=%s\n' "$WEB_PORT" >>"$env_file"
    fi
  else
    cat >"$env_file" <<EOF
WEB_PORT=${WEB_PORT}
PLANTUML_RENDERER=server
RENDER_PROXY_PASS=http://bridge:8080/
PLANTUML_SERVER=http://127.0.0.1:8080
EOF
  fi
}

# Install overlay: publish bridge on the host and point the frontend at
# host-gateway. This keeps /api and /plantuml working even when Docker Compose
# project networks cannot carry inter-container traffic (some nested VMs).
write_install_overlay() {
  local dest_dir="$1"
  cat >"${dest_dir}/docker-compose.install.yml" <<'YAML'
services:
  bridge:
    ports:
      - "8770:8770"
      - "8080:8080"
  frontend:
    extra_hosts:
      - "bridge:host-gateway"
YAML
}

compose_in() {
  local dest_dir="$1"
  shift
  (
    cd "$dest_dir"
    # Fixed project name so version dirs like 1.1.0 do not become project "110".
    COMPOSE_PROJECT_NAME=cofidiagrams WEB_PORT="$WEB_PORT" docker_bin compose \
      -f docker-compose.yml \
      -f docker-compose.bridge.yml \
      -f docker-compose.install.yml \
      "$@"
  )
}

# Replace bundle run/stop helpers so they share COMPOSE_PROJECT_NAME with this installer.
write_lifecycle_scripts() {
  local dest_dir="$1"
  write_install_overlay "$dest_dir"
  cat >"${dest_dir}/run.sh" <<'RUN'
#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
PORT="${WEB_PORT:-8088}"
command -v docker >/dev/null 2>&1 || { echo "ERROR: docker not found" >&2; exit 1; }
echo "[run] Loading images from images.tar (first run / upgrade) ..."
docker load -i images.tar
echo "[run] Starting editor (bridge) ..."
COMPOSE_PROJECT_NAME=cofidiagrams WEB_PORT="$PORT" docker compose \
  -f docker-compose.yml -f docker-compose.bridge.yml -f docker-compose.install.yml up -d
echo "[run] Waiting for the editor on :${PORT} ..."
i=0
while [ "$i" -lt 90 ]; do
  code="$(curl -sS -o /dev/null -w '%{http_code}' --connect-timeout 2 --max-time 3 "http://127.0.0.1:${PORT}/" 2>/dev/null || true)"
  [ "$code" = "200" ] && break
  i=$((i+1)); sleep 1
done
code="$(curl -sS -o /dev/null -w '%{http_code}' --connect-timeout 2 --max-time 3 "http://127.0.0.1:${PORT}/" 2>/dev/null || true)"
if [ "$code" = "200" ]; then
  echo "[run] Editor:  http://127.0.0.1:${PORT}/"
  echo "[run] Health:  http://127.0.0.1:${PORT}/api/health"
else
  echo "[run] WARNING: editor did not respond on :${PORT} within timeout" >&2
  COMPOSE_PROJECT_NAME=cofidiagrams docker compose \
    -f docker-compose.yml -f docker-compose.bridge.yml -f docker-compose.install.yml logs --tail=80 >&2 || true
  exit 1
fi
echo "[run] Stop with: ./stop.sh"
RUN
  cat >"${dest_dir}/stop.sh" <<'STOP'
#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
COMPOSE_PROJECT_NAME=cofidiagrams docker compose \
  -f docker-compose.yml -f docker-compose.bridge.yml -f docker-compose.install.yml \
  --profile llm down "$@"
STOP
  chmod +x "${dest_dir}/run.sh" "${dest_dir}/stop.sh"
}

link_entry_points() {
  local name target
  mkdir -p "$BIN_DIR"
  # shellcheck disable=SC2086
  for name in $ENTRY_POINTS; do
    target="${COFIDIAGRAMS_HOME}/current/bin/${name}"
    if [ ! -e "$target" ]; then
      die "Entry point missing after install: ${target}"
    fi
    ln -sfn "$target" "${BIN_DIR}/${name}"
    ok "Linked ${BIN_DIR}/${name} -> ${target}"
  done
}

http_ok() {
  # Short timeout: nginx can hang proxying /api while the bridge warms up.
  local code
  code="$(curl -sS -o /dev/null -w '%{http_code}' --connect-timeout 2 --max-time 3 "$1" 2>/dev/null || true)"
  [ "$code" = "200" ]
}

wait_for_editor() {
  local port="$1"
  local url="http://127.0.0.1:${port}/"
  local health="http://127.0.0.1:${port}/api/health"
  local i=0
  info "Waiting for editor at ${url}"
  while [ "$i" -lt 90 ]; do
    if http_ok "$url"; then
      ok "Editor is up: ${url}"
      # Bridge JVM / picoweb can lag the static UI by a few seconds.
      i=0
      while [ "$i" -lt 60 ]; do
        if http_ok "$health"; then
          ok "Health check OK: ${health}"
          return 0
        fi
        i=$((i + 1))
        sleep 1
      done
      warn "UI responds but ${health} is not ready yet. Preview may still work; Fix/Generate need matrix-safe."
      return 0
    fi
    i=$((i + 1))
    sleep 1
  done
  die "Editor did not become ready on ${url} within 90s.
Check: cofidiagrams-down; cofidiagrams-up
Or: docker compose logs in ${COFIDIAGRAMS_HOME}/current"
}

open_url() {
  local url="$1"
  if [ "${OPEN_BROWSER:-1}" != "1" ]; then
    return 0
  fi
  if command -v open >/dev/null 2>&1; then
    open "$url" >/dev/null 2>&1 || true
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 || true
  fi
}

print_success() {
  local url="http://127.0.0.1:${WEB_PORT}/"
  printf '\n'
  ok "${PRODUCT_NAME} is running"
  printf '\n'
  printf '  Editor:  %s\n' "$url"
  printf '  Health:  %sapi/health\n' "$url"
  printf '  Stop:    cofidiagrams-down\n'
  printf '  Start:   cofidiagrams-up\n'
  if ! is_on_path "$BIN_DIR"; then
    printf '\n'
    printf '  Add helpers to PATH:\n'
    # Intentional: print a copy-pasteable snippet with literal $PATH.
    # shellcheck disable=SC2016
    printf '    export PATH="%s:$PATH"\n' "$BIN_DIR"
  fi
  printf '\n'
  printf 'Docs: https://keepdevops.github.io/cofidiagrams-ai/\n'
}

uninstall() {
  info "Uninstalling ${PRODUCT_NAME}"
  if configure_docker_cmd 2>/dev/null; then
    if [ -d "${COFIDIAGRAMS_HOME}/current" ]; then
      info "Stopping compose stack"
      compose_in "${COFIDIAGRAMS_HOME}/current" --profile llm down || \
        warn "compose down reported an error; continuing uninstall"
    fi
    # Fallback: remove any leftover containers from older project-name schemes.
    while read -r cid; do
      [ -n "$cid" ] || continue
      docker_bin rm -f "$cid" >/dev/null 2>&1 || true
    done < <(docker_bin ps -aq --filter "label=com.docker.compose.project=cofidiagrams" 2>/dev/null || true)
    while read -r cid; do
      [ -n "$cid" ] || continue
      docker_bin rm -f "$cid" >/dev/null 2>&1 || true
    done < <(docker_bin ps -aq --filter "name=cofidiagrams" 2>/dev/null || true)
  else
    warn "docker not available; skipped compose down"
  fi

  # shellcheck disable=SC2086
  for name in $ENTRY_POINTS; do
    link="${BIN_DIR}/${name}"
    if [ -L "$link" ] || [ -e "$link" ]; then
      rm -f "$link"
      ok "Removed ${link}"
    fi
  done

  if [ -e "$COFIDIAGRAMS_HOME" ] || [ -L "$COFIDIAGRAMS_HOME" ]; then
    rm -rf "$COFIDIAGRAMS_HOME"
    ok "Removed ${COFIDIAGRAMS_HOME}"
  else
    info "No install directory at ${COFIDIAGRAMS_HOME}"
  fi
  ok "Uninstall complete"
  warn "Docker images left on the host were not removed (docker image ls | grep plantuml-editor)."
}

start_stack() {
  local dest_dir="$1"
  write_runtime_env "$dest_dir"
  info "Loading container images"
  docker_bin load -i "${dest_dir}/images.tar"
  info "Starting compose (bridge)"
  compose_in "$dest_dir" up -d
  wait_for_editor "$WEB_PORT"
  open_url "http://127.0.0.1:${WEB_PORT}/"
  print_success
}

main() {
  detect_platform

  if [ "$DO_UNINSTALL" -eq 1 ]; then
    uninstall
    exit 0
  fi

  info "${PRODUCT_NAME} installer ${INSTALLER_VERSION}"
  info "Detected host: ${PLATFORM_LABEL} (image arch linux/${DOCKER_ARCH})"
  info "Release repo: ${COFIDIAGRAMS_REPO}"

  ensure_prerequisites

  local version tag archive_name sums_name dest_dir tmp resolved
  local archive_path sums_path required legacy_name

  resolved="$(resolve_release)"
  version="$(printf '%s' "$resolved" | awk -F'\t' '{print $1}')"
  tag="$(printf '%s' "$resolved" | awk -F'\t' '{print $2}')"

  archive_name="cofidiagrams-ai-${version}-linux-${DOCKER_ARCH}-${RELEASE_ASSET_SUFFIX}.tar.gz"
  legacy_name="cofidiagrams-ai-${version}-${RELEASE_ASSET_SUFFIX}.tar.gz"
  sums_name="SHA256SUMS"
  dest_dir="${COFIDIAGRAMS_HOME}/${version}"

  info "Release: ${tag} (version ${version})"
  info "Asset: ${archive_name}"

  tmp="$(mktemp -d "${TMPDIR:-/tmp}/cofidiagrams-install.XXXXXX")"
  # shellcheck disable=SC2064
  trap 'rm -rf "${tmp:-}"' EXIT

  archive_path="${tmp}/${archive_name}"
  sums_path="${tmp}/${sums_name}"

  info "Downloading ${sums_name}"
  # shellcheck disable=SC2046
  fetch_to "$sums_path" $(download_url_candidates "$version" "$tag" "$sums_name") || \
    die "Could not download ${sums_name} for ${tag}."

  info "Downloading ${archive_name}"
  # shellcheck disable=SC2046
  if ! fetch_to "$archive_path" $(download_url_candidates "$version" "$tag" "$archive_name"); then
    # Fallback for older releases that shipped a single un-arched asset (linux/amd64 only).
    if [ "$DOCKER_ARCH" = "amd64" ]; then
      warn "Arch-specific asset missing; trying legacy name ${legacy_name}"
      archive_name="$legacy_name"
      archive_path="${tmp}/${archive_name}"
      # shellcheck disable=SC2046
      fetch_to "$archive_path" $(download_url_candidates "$version" "$tag" "$archive_name") || \
        die "No release bundle for linux/${DOCKER_ARCH} on ${tag}.
Expected: cofidiagrams-ai-${version}-linux-${DOCKER_ARCH}-${RELEASE_ASSET_SUFFIX}.tar.gz
Available releases: ${GITHUB_HOST}/${COFIDIAGRAMS_REPO}/releases"
    else
      die "No release bundle for linux/${DOCKER_ARCH} on ${tag}.
This host needs the linux/${DOCKER_ARCH} air-gap bridge asset.
Published arches are listed in ${GITHUB_HOST}/${COFIDIAGRAMS_REPO}/releases
Expected file: cofidiagrams-ai-${version}-linux-${DOCKER_ARCH}-${RELEASE_ASSET_SUFFIX}.tar.gz"
    fi
  fi

  verify_sha256 "$sums_path" "$archive_name" "$archive_path"

  info "Installing into ${dest_dir}"
  mkdir -p "$COFIDIAGRAMS_HOME"
  unpack_archive "$archive_path" "$dest_dir"

  for required in run.sh stop.sh images.tar \
      docker-compose.yml docker-compose.bridge.yml docker-compose.airgap.yml \
      bin/cofidiagrams-up bin/cofidiagrams-down; do
    if [ ! -e "${dest_dir}/${required}" ]; then
      die "Archive layout missing ${required} under ${dest_dir}."
    fi
  done
  chmod +x "${dest_dir}/bin/cofidiagrams-up" "${dest_dir}/bin/cofidiagrams-down"
  write_lifecycle_scripts "$dest_dir"

  ln -sfn "$dest_dir" "${COFIDIAGRAMS_HOME}/current"
  ok "Pointed ${COFIDIAGRAMS_HOME}/current -> ${dest_dir}"

  link_entry_points
  start_stack "$dest_dir"
}

main
