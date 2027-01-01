#!/usr/bin/env bash
# cofidiagrams-ai installer: fetch the GitHub Release air-gap bridge bundle.
# Usage:
#   curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash
#   curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --dry-run
#   COFIDIAGRAMS_VERSION=1.0.0 ./install.sh
#   ./install.sh --version 1.0.0
#   ./install.sh --uninstall
#
# Environment:
#   COFIDIAGRAMS_REPO     GitHub owner/name for releases (default: keepdevops/cofidiagrams-ai)
#   COFIDIAGRAMS_VERSION  Pin a release version (same as --version <tag>)
#   COFIDIAGRAMS_HOME     Install root (default: ~/.cofidiagrams-ai)
#   BIN_DIR               Symlink directory (default: ~/.local/bin)

set -euo pipefail

INSTALLER_VERSION="0.1.0"
PRODUCT_NAME="cofidiagrams-ai"
ENTRY_POINTS="cofidiagrams-up cofidiagrams-down"
RELEASE_ASSET_SUFFIX="airgap-bridge"

COFIDIAGRAMS_REPO="${COFIDIAGRAMS_REPO:-keepdevops/cofidiagrams-ai}"
COFIDIAGRAMS_HOME="${COFIDIAGRAMS_HOME:-${HOME}/.cofidiagrams-ai}"
BIN_DIR="${BIN_DIR:-${HOME}/.local/bin}"
GITHUB_API="${GITHUB_API:-https://api.github.com}"
GITHUB_HOST="${GITHUB_HOST:-https://github.com}"

DRY_RUN=0
DO_UNINSTALL=0
PINNED_VERSION="${COFIDIAGRAMS_VERSION:-}"
PRINT_INSTALLER_VERSION=0

info()  { printf '%s\n' "-> $*"; }
ok()    { printf '%s\n' "OK $*"; }
warn()  { printf '%s\n' "! $*" >&2; }
die()   { printf '%s\n' "ERROR: $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
cofidiagrams-ai installer

Usage:
  install.sh [--dry-run] [--version <tag>]
  install.sh --uninstall
  install.sh --version          # print this installer version
  install.sh -h | --help

Options:
  --dry-run           Show what would be installed; do not download or write files
  --version <tag>     Install a specific release tag (e.g. 1.0.0 or v1.0.0)
  --version           With no argument: print the installer script version
  --uninstall         Remove entry-point symlinks and ~/.cofidiagrams-ai
  -h, --help          Show this help

Environment:
  COFIDIAGRAMS_REPO     GitHub repo for releases (default: keepdevops/cofidiagrams-ai)
  COFIDIAGRAMS_VERSION  Pin a release version (same as --version <tag>)
  COFIDIAGRAMS_HOME     Install root (default: ~/.cofidiagrams-ai)
  BIN_DIR               Symlink directory (default: ~/.local/bin)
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

while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --dry-run)
      DRY_RUN=1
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

uninstall() {
  info "Uninstalling ${PRODUCT_NAME}"
  # shellcheck disable=SC2086
  for name in $ENTRY_POINTS; do
    link="${BIN_DIR}/${name}"
    if [ -L "$link" ] || [ -e "$link" ]; then
      if [ "$DRY_RUN" -eq 1 ]; then
        info "[dry-run] would remove ${link}"
      else
        rm -f "$link"
        ok "Removed ${link}"
      fi
    fi
  done
  if [ -e "$COFIDIAGRAMS_HOME" ] || [ -L "$COFIDIAGRAMS_HOME" ]; then
    if [ "$DRY_RUN" -eq 1 ]; then
      info "[dry-run] would remove ${COFIDIAGRAMS_HOME}"
    else
      rm -rf "$COFIDIAGRAMS_HOME"
      ok "Removed ${COFIDIAGRAMS_HOME}"
    fi
  else
    info "No install directory at ${COFIDIAGRAMS_HOME}"
  fi
  ok "Uninstall complete"
  warn "Docker images already loaded on this host were not removed."
}

if [ "$DO_UNINSTALL" -eq 1 ]; then
  uninstall
  exit 0
fi

detect_platform() {
  local os
  os="$(uname -s | tr '[:upper:]' '[:lower:]')"
  case "$os" in
    linux|darwin)
      PLATFORM="$os"
      ;;
    *)
      die "Unsupported OS: $(uname -s). Supported hosts: Linux or macOS with Docker."
      ;;
  esac
}

need_docker() {
  need_cmd docker
  if ! docker compose version >/dev/null 2>&1; then
    die "Docker Compose v2 is required (docker compose)."
  fi
}

# Prints: VERSION\tTAG  (tag includes leading v; VERSION does not)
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
    if ! json="$(curl -fsSL "$api_url" 2>/dev/null)"; then
      api_url="${GITHUB_API}/repos/${COFIDIAGRAMS_REPO}/releases/tags/${PINNED_VERSION}"
      json="$(curl -fsSL "$api_url" 2>/dev/null)" || \
        die "No GitHub Release found for ${PINNED_VERSION} in ${COFIDIAGRAMS_REPO}.
Expected tag v${version} with assets cofidiagrams-ai-${version}-${RELEASE_ASSET_SUFFIX}.tar.gz and SHA256SUMS.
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
    if ! json="$(curl -fsSL "$api_url" 2>/dev/null)"; then
      die "No GitHub Release found for ${COFIDIAGRAMS_REPO} yet.
Publish a release tagged v<version> with assets:
  cofidiagrams-ai-<version>-${RELEASE_ASSET_SUFFIX}.tar.gz
  SHA256SUMS
then re-run this installer.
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

fetch_to() {
  local dest="$1"
  shift
  local url
  for url in "$@"; do
    if curl -fsSL "$url" -o "$dest"; then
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
  [ -n "$expected" ] || die "No SHA256 entry for ${archive_name} in SHA256SUMS."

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

  mkdir -p "$dest_dir"
  if [ "$top_count" -eq 1 ] && [ -d "${stage}/${top_name}" ]; then
    # Single top-level package dir: strip it.
    tar -xzf "$archive_path" -C "$dest_dir" --strip-components=1
  else
    tar -xzf "$archive_path" -C "$dest_dir"
  fi
  rm -rf "$stage"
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

print_next_steps() {
  printf '\n'
  ok "${PRODUCT_NAME} installed"
  printf '\n'
  printf 'Next steps:\n'
  if ! is_on_path "$BIN_DIR"; then
    printf "  0. Ensure %s is on your PATH:\n" "$BIN_DIR"
    printf "       export PATH=\"%s:\$PATH\"\n" "$BIN_DIR"
  fi
  printf '  1. cofidiagrams-up\n'
  printf '  2. Open http://localhost:8088/  (WEB_PORT overrides the port)\n'
  printf '  3. cofidiagrams-down\n'
  printf '\n'
  printf 'Docs: https://keepdevops.github.io/cofidiagrams-ai/\n'
  printf 'Install notes: https://github.com/keepdevops/cofidiagrams-ai/blob/main/INSTALL.md\n'
  printf 'Uninstall:\n'
  printf '  curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --uninstall\n'
}

main() {
  detect_platform
  need_cmd curl
  need_cmd tar
  need_cmd mktemp
  need_docker

  info "${PRODUCT_NAME} installer ${INSTALLER_VERSION}"
  info "Host OS: ${PLATFORM}"
  info "Release repo: ${COFIDIAGRAMS_REPO}"
  if [ -n "$PINNED_VERSION" ]; then
    info "Pinned version: ${PINNED_VERSION}"
  fi

  local version tag archive_name sums_name dest_dir tmp resolved
  local archive_path sums_path required

  resolved="$(resolve_release)"
  version="$(printf '%s' "$resolved" | awk -F'\t' '{print $1}')"
  tag="$(printf '%s' "$resolved" | awk -F'\t' '{print $2}')"

  archive_name="cofidiagrams-ai-${version}-${RELEASE_ASSET_SUFFIX}.tar.gz"
  sums_name="SHA256SUMS"
  dest_dir="${COFIDIAGRAMS_HOME}/${version}"

  info "Release: ${tag} (version ${version})"
  info "Asset: ${archive_name}"

  if [ "$DRY_RUN" -eq 1 ]; then
    info "[dry-run] would download ${archive_name} and ${sums_name}"
    info "[dry-run] would verify SHA256 (sha256sum or shasum -a 256)"
    info "[dry-run] would unpack to ${dest_dir}/ (run.sh, stop.sh, images.tar, compose, bin/)"
    info "[dry-run] would symlink ${COFIDIAGRAMS_HOME}/current -> ${dest_dir}"
    # shellcheck disable=SC2086
    for name in $ENTRY_POINTS; do
      info "[dry-run] would symlink ${BIN_DIR}/${name} -> ${COFIDIAGRAMS_HOME}/current/bin/${name}"
    done
    ok "Dry-run complete (nothing installed)"
    return 0
  fi

  tmp="$(mktemp -d "${TMPDIR:-/tmp}/cofidiagrams-install.XXXXXX")"
  # shellcheck disable=SC2064
  trap 'rm -rf "${tmp:-}"' EXIT

  archive_path="${tmp}/${archive_name}"
  sums_path="${tmp}/${sums_name}"

  info "Downloading ${sums_name}"
  # shellcheck disable=SC2046
  fetch_to "$sums_path" $(download_url_candidates "$version" "$tag" "$sums_name") || \
    die "Could not download ${sums_name} for ${tag} from ${COFIDIAGRAMS_REPO}."

  info "Downloading ${archive_name}"
  # shellcheck disable=SC2046
  fetch_to "$archive_path" $(download_url_candidates "$version" "$tag" "$archive_name") || \
    die "Could not download ${archive_name} for ${tag} from ${COFIDIAGRAMS_REPO}.
Expected asset: cofidiagrams-ai-<version>-${RELEASE_ASSET_SUFFIX}.tar.gz on tag ${tag}."

  verify_sha256 "$sums_path" "$archive_name" "$archive_path"

  if [ -d "$dest_dir" ]; then
    rm -rf "$dest_dir"
  fi
  mkdir -p "$COFIDIAGRAMS_HOME"
  unpack_archive "$archive_path" "$dest_dir"

  for required in run.sh stop.sh images.tar bin/cofidiagrams-up bin/cofidiagrams-down; do
    if [ ! -e "${dest_dir}/${required}" ]; then
      die "Archive layout missing ${required} under ${dest_dir}."
    fi
  done
  chmod +x "${dest_dir}/run.sh" "${dest_dir}/stop.sh" \
    "${dest_dir}/bin/cofidiagrams-up" "${dest_dir}/bin/cofidiagrams-down"

  ln -sfn "$dest_dir" "${COFIDIAGRAMS_HOME}/current"
  ok "Pointed ${COFIDIAGRAMS_HOME}/current -> ${dest_dir}"

  link_entry_points
  print_next_steps
}

main
