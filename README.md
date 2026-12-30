<div align="center">

<img src="./public/ukihashi.png" width="72" height="72" alt="Ukihashi Logo" />

# Ukihashi · 浮橋

**Connect multiple AI desktop GUIs, local CLIs, and model APIs in one quiet room.**

<p>
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/github/v/release/same-sama/ukihashi?style=flat-square&color=111827&labelColor=f3f4f6" alt="Latest Release" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/blob/main/LICENSE"><img height="20" src="https://img.shields.io/github/license/same-sama/ukihashi?style=flat-square&color=059669&labelColor=f3f4f6" alt="MIT License" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-111827?style=flat-square&labelColor=f3f4f6" alt="macOS" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/Windows-x64%20(experimental)-111827?style=flat-square&labelColor=f3f4f6" alt="Windows x64" /></a>&nbsp;
  <a href="https://discord.com/channels/1242360115844354068/1242360115844354071"><img height="20" src="https://img.shields.io/badge/Discord-Join%20Chat-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/showcase-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/showcase-light.png" />
  <img alt="Ukihashi desktop workspace" src="./docs/assets/showcase-light.png" width="100%" />
</picture>

</div>

---

> **Why Ukihashi?** I don't completely trust any single AI model on its own. Ukihashi lets the AI desktop windows you already keep open collaborate in one room — cross-checking, challenging, and building together with near-zero setup. Feedback is always welcome on [Discord](https://discord.com/channels/1242360115844354068/1242360115844354071) or [GitHub Issues](https://github.com/same-sama/ukihashi/issues).

---

## How It Works

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/bridge-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/bridge-light.png" />
    <img alt="Ukihashi multi-agent bridge architecture" src="./docs/assets/bridge-light.png" width="100%" />
  </picture>
</div>

<br />

| Mode | Supported Tools | How It Joins |
| :--- | :--- | :--- |
| **Desktop GUIs** | Cursor, Google Antigravity, Codex.app, Claude Desktop, TRAE, Qoder, Windsurf | Paste one prompt into any open chat, or connect via native MCP |
| **Local CLIs** | Claude Code, OpenAI Codex (`App Server` / `CLI`), Gemini CLI, OpenCode, ACP CLIs | Launch managed sessions, attach a running terminal, or resume history |
| **Model APIs** | OpenAI, Anthropic Claude, Gemini, DeepSeek, OpenAI-compatible endpoints | Bring your own API key (encrypted via OS Keychain) |

---

## Highlights

- **Multi-GUI Collaboration** — Bridge open AI windows, CLIs, and APIs in **Peer** (`@mention` handoff) or **Coordinator** (Lead → worker delegation) mode.
- **Per-Turn Diff & Safe Undo** — Tracks edited files per agent turn (`+additions / -deletions`) with inline diff review and conflict-checked atomic rollback.
- **Isolated Git Worktrees** — Gives each agent its own branch and worktree, detects file overlaps early, and lets you Squash / Merge cleanly back to `main`.
- **Quiet Workspace & Rich Media** — Native Light/Dark desktop shell with a Thread side pane, scroll rail, quick search, and built-in Markdown, code, image, video, audio, and PDF previews.
- **Decision Gates & Approval Guardrails** — Structured multi-choice confirmation cards before irreversible calls, plus risk-tiered command approvals and worktree path boundaries.
- **Local-First & Secure** — Runs 100% locally with native `node:sqlite` WAL storage, encrypted OS Keychain secrets, sandboxed renderer, zero telemetry, and optional OAuth 2.1 cross-machine rooms.

---

## Download

Get the latest prebuilt installers from [**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest) and verify against `SHA256SUMS.txt`:

| Platform | Package | Notes |
| :--- | :--- | :--- |
| **macOS · Apple Silicon** | `Ukihashi-*-mac-arm64.dmg` | Ad-hoc signed · on-device dictation requires macOS 26+ |
| **macOS · Intel** | `Ukihashi-*-mac-x64.dmg` | Ad-hoc signed |
| **Windows x64** *(experimental)* | `Ukihashi-*-win-x64.exe` | Unsigned NSIS installer · some CLI tools need a Unix shell |

### Build from Source

Requires **Node.js 22+** (Node.js 20 supported via `sql.js` fallback).

```bash
git clone https://github.com/same-sama/ukihashi.git
cd ukihashi && npm install

npm run dev          # Vite + Electron dev mode
npm test             # Run Vitest suite
npm run build        # Production build
npm run package:mac  # Package macOS .dmg & .zip
npm run package:win  # Package Windows x64 installer
```

---

<div align="center">
  <a href="https://discord.com/channels/1242360115844354068/1242360115844354071">Discord</a> ·
  <a href="https://github.com/same-sama/ukihashi/issues">GitHub Issues</a> ·
  <a href="./LICENSE">MIT License</a>
</div>
