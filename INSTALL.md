# Install Cofidiagrams

## One-liner

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash
```

With auto-confirm for package manager / Docker installs:

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --yes
```

That single command ends with a running editor at http://127.0.0.1:8088/.

## What the installer does

1. Detects OS and arch: Linux x86_64 / arm64, macOS arm64 / x86_64.
2. Ensures `curl` and `tar` (installs via apt/dnf/yum on Linux when missing).
3. Ensures Docker:
   - **Linux:** Docker Engine + Compose v2 via get.docker.com (asks once before sudo, or use `--yes`). Starts the Docker service and adds the user to the `docker` group, or falls back to `sudo docker`.
   - **macOS:** Reuses Docker Desktop or Colima when `docker` / `colima` are already on PATH. Only calls Homebrew when `brew --prefix` is writable by your user. If Docker is missing and Homebrew is not writable (common when `/opt/homebrew` belongs to another macOS account), prints install links for Docker Desktop or Colima and exits cleanly.
4. Resolves the latest (or `--version`-pinned) GitHub Release on `keepdevops/cofidiagrams-ai`.
5. Downloads the arch-matched asset and `SHA256SUMS`:
   - `cofidiagrams-ai-<version>-linux-amd64-airgap-bridge.tar.gz`
   - `cofidiagrams-ai-<version>-linux-arm64-airgap-bridge.tar.gz`
6. Verifies the checksum, unpacks into `~/.cofidiagrams-ai/<version>/`, points `current` at it, and links `cofidiagrams-up` / `cofidiagrams-down` into `~/.local/bin`.
7. Writes a small `docker-compose.install.yml` overlay (publishes the bridge on host ports 8770/8080 and points the frontend at `bridge:host-gateway` so `/api` and `/plantuml` work even when Compose project networks are unreliable), runs `docker load`, `docker compose up -d`, waits until the editor on port 8088 returns HTTP 200 (and `/api/health` when ready), then prints (and tries to open) the URL.

Re-running upgrades in place (new version dir, reload images, compose up again).

### Flags

| Flag | Meaning |
|------|---------|
| `--yes` | Non-interactive; auto-confirm sudo / Homebrew installs |
| `--version <tag>` | Pin a release (`1.1.0` or `v1.1.0`) |
| `--version` | Print the installer script version |
| `--uninstall` | Compose down, remove `~/.cofidiagrams-ai` and helper symlinks |

### Environment

| Variable | Default |
|----------|---------|
| `COFIDIAGRAMS_REPO` | `keepdevops/cofidiagrams-ai` |
| `COFIDIAGRAMS_VERSION` | unset (latest) |
| `COFIDIAGRAMS_HOME` | `~/.cofidiagrams-ai` |
| `BIN_DIR` | `~/.local/bin` |
| `WEB_PORT` | `8088` |

## Supported platforms

| Host | Bundle used |
|------|-------------|
| Linux x86_64 | `linux-amd64` |
| Linux arm64 | `linux-arm64` |
| macOS arm64 | `linux-arm64` (Colima / Docker Desktop) |
| macOS x86_64 | `linux-amd64` |

If no bundle exists for the arch, the installer prints a clear error and exits (it does not fail silently).

## After install

```bash
cofidiagrams-up      # already started by install.sh; use to restart
cofidiagrams-down
```

Port override: `WEB_PORT=9000 curl -fsSL … | bash -s -- --yes` or `WEB_PORT=9000 cofidiagrams-up`.

## Uninstall

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --uninstall --yes
```

Does not remove Docker itself or already-loaded `plantuml-editor-*` images.

## Releases

https://github.com/keepdevops/cofidiagrams-ai/releases

## License notes

Apache License 2.0 for this project's materials. The PlantUML jar inside the bridge image remains GPL-3.0. See [LICENSE](LICENSE).
