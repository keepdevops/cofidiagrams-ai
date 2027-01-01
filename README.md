# cofidiagrams-ai

Public install face for **Cofidiagrams**: a browser-based PlantUML and Mermaid diagram editor with live preview, AI-assisted Fix / Generate through a local matrix-safe LLM, and a visual Designer canvas. Packaged to run fully air-gapped with Docker.

**Source code is private.** This repository ships the website, installer, and GitHub Releases only.

Product site: [https://keepdevops.github.io/cofidiagrams-ai/](https://keepdevops.github.io/cofidiagrams-ai/)

## Install

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash
```

Or from a clone:

```bash
./install.sh
./install.sh --dry-run
./install.sh --version 1.0.0
./install.sh --uninstall
```

The installer downloads `cofidiagrams-ai-<version>-airgap-bridge.tar.gz` plus `SHA256SUMS` from [`keepdevops/cofidiagrams-ai` Releases](https://github.com/keepdevops/cofidiagrams-ai/releases) (tag `v<version>`), verifies the checksum, unpacks into `~/.cofidiagrams-ai/<version>/`, points `~/.cofidiagrams-ai/current` at it, and symlinks:

| Symlink | Target |
|---------|--------|
| `~/.local/bin/cofidiagrams-up` | `~/.cofidiagrams-ai/current/bin/cofidiagrams-up` |
| `~/.local/bin/cofidiagrams-down` | `~/.cofidiagrams-ai/current/bin/cofidiagrams-down` |

Then start the stack (Docker Engine + Compose v2 required):

```bash
cofidiagrams-up
# open http://localhost:8088/
cofidiagrams-down
```

Override the published port with `WEB_PORT=9000 cofidiagrams-up`. See [INSTALL.md](INSTALL.md) for details.

## System requirements

- **Docker Engine** and **Compose v2** on the host
- **Supported hosts:** Linux or macOS with Docker (published images are `linux/amd64`)
- Optional: a running **matrix-safe** LLM for Fix / Generate (weights are not shipped). Without it, the editor still loads and previews; Fix / Generate return HTTP 502
- Ensure `~/.local/bin` is on your `PATH`

Windows is not documented as an install target in this project's build setup.

## License

This project is licensed under the Apache License 2.0. See [LICENSE](LICENSE). Copyright 2026 Bret Kuhne, Coficube LLC.

The bundled **plantuml.jar** inside the bridge image is third-party PlantUML software under the **GNU General Public License version 3** (or later). That jar keeps its own license and is not covered by this repository's Apache 2.0 grant.
