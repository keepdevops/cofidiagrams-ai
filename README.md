# cofidiagrams-ai

Public install face for **Cofidiagrams**: a browser-based PlantUML and Mermaid diagram editor with live preview, AI-assisted Fix / Generate through a local matrix-safe LLM, and a visual Designer canvas. Packaged to run fully air-gapped with Docker.

**Source code is private.** This repository ships the website, installer, and GitHub Releases only.

Product site: [https://keepdevops.github.io/cofidiagrams-ai/](https://keepdevops.github.io/cofidiagrams-ai/)

## Install

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash
```

Non-interactive (auto-confirm Docker / Homebrew installs):

```bash
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --yes
```

One command detects the host, installs missing prerequisites (Docker Engine + Compose on Linux; on macOS it reuses Docker Desktop or Colima when present, and only uses Homebrew when the prefix is writable), downloads the arch-matched release bundle, verifies `SHA256SUMS`, loads images, starts Compose, waits for the editor on port **8088**, and prints the URL.

```bash
# pin a release
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --version 1.1.0 --yes

# stop and remove the install
curl -fsSL https://keepdevops.github.io/cofidiagrams-ai/install.sh | bash -s -- --uninstall --yes
```

After install: `cofidiagrams-up` / `cofidiagrams-down` (symlinked into `~/.local/bin`). Re-running the installer upgrades in place.

Details: [INSTALL.md](INSTALL.md). Releases: [GitHub Releases](https://github.com/keepdevops/cofidiagrams-ai/releases).

## System requirements

The installer installs what it can. After a successful run you need:

- **Docker Engine + Compose v2** (installed by the script on Linux; Colima or Docker Desktop on macOS)
- **Supported hosts:** Linux x86_64, Linux arm64, macOS arm64, macOS x86_64
- **Release images:** `linux/amd64` and `linux/arm64` air-gap bridge bundles
- Optional: a running **matrix-safe** LLM for Fix / Generate (weights are not shipped). Without it, the editor loads and previews; Fix / Generate return HTTP 502

## License

This project is licensed under the Apache License 2.0. See [LICENSE](LICENSE). Copyright 2026 Bret Kuhne, Coficube LLC.

The bundled **plantuml.jar** inside the bridge image is third-party PlantUML software under the **GNU General Public License version 3** (or later). That jar keeps its own license and is not covered by this repository's Apache 2.0 grant.
