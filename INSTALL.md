# Install Cofidiagrams

This repository publishes a **Docker air-gap bridge** bundle. Containers are the supported install path from the original build setup (`scripts/docker-up.sh bridge`, `scripts/airgap-bundle.sh bridge`).

## One-line install

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash
```

Preview without writing files:

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --dry-run
```

Pin a version:

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --version 1.0.0
# or
COFIDIAGRAMS_VERSION=1.0.0 bash install.sh
```

## What the installer does

1. Detects a Docker-capable host on **Linux** or **macOS** (refuses other OS names from `uname`).
2. Resolves the latest (or pinned) GitHub Release on `keepdevops/cofidiagrams-ai` with tag `v<version>`.
3. Downloads:
   - `cofidiagrams-ai-<version>-airgap-bridge.tar.gz`
   - `SHA256SUMS`
4. Verifies the archive checksum (`sha256sum`, or `shasum -a 256` on macOS).
5. Unpacks into `~/.cofidiagrams-ai/<version>/` (override with `COFIDIAGRAMS_HOME`).
6. Points `~/.cofidiagrams-ai/current` at that version.
7. Symlinks `cofidiagrams-up` and `cofidiagrams-down` into `~/.local/bin` (override with `BIN_DIR`).

If no Release exists yet, the installer exits with a clear error.

## After install

```bash
cofidiagrams-up
# Editor: http://localhost:8088/
# Health: http://localhost:8088/api/health
cofidiagrams-down
```

Port override:

```bash
WEB_PORT=9000 cofidiagrams-up
```

The bundle includes:

- `images.tar` — `linux/amd64` images: frontend (nginx SPA) and bridge with in-container `plantuml.jar` (picoweb + Graphviz)
- Compose files with the air-gap egress lockdown overlay (`internal: true` network for content services)
- `.env` tunables such as `WEB_PORT`

`run.sh` loads the images once, then starts Compose. No application source tree is required on the host.

## System requirements

| Requirement | Notes |
|-------------|--------|
| Docker Engine + Compose v2 | Required. The installer checks `docker` and `docker compose`. |
| Linux or macOS | Documented hosts. Images are `linux/amd64` (Docker Desktop on Apple Silicon can run them). |
| curl, tar | Required by the installer |
| sha256sum or shasum | Checksum verification |
| matrix-safe (optional) | Separate project on `:8765` for Fix / Generate. Weights are never baked into images. |

### Not shipped in this release

- **server** render mode (external `plantuml/plantuml-server` or Kroki image)
- In-container **LLM** profile (`matrix-safe` image + `MODEL_DIR` weights)
- Host-process / Vite local-dev scripts from the private source tree

Those paths exist in the private source build setup. This public install ships the self-contained **bridge** air-gap bundle only.

## Uninstall

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --uninstall
```

Removes the `~/.local/bin` symlinks and `~/.cofidiagrams-ai`. It does not remove Docker images already loaded on the host (`plantuml-editor-frontend:local`, `plantuml-editor-bridge-jar:local`).

## Releases

Assets: [https://github.com/keepdevops/cofidiagrams-ai/releases](https://github.com/keepdevops/cofidiagrams-ai/releases)

## License notes

Apache License 2.0 for this project's materials. The PlantUML jar inside the bridge image remains GPL-3.0. See [LICENSE](LICENSE) and the product site.
