<div align="center">

<img src="./public/ukihashi.png" width="76" height="76" alt="Ukihashi Logo" />

# Ukihashi · 浮橋

**A lightweight desktop bridge for connecting multiple AI GUI windows, local CLIs, and model APIs in one shared workspace.**

<p>
  <a href="./README.md"><strong>English</strong></a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.ja.md">日本語</a>
</p>

<p align="center"><a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/github/v/release/same-sama/ukihashi?style=flat-square&color=111827&labelColor=f3f4f6" alt="Latest Release" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/blob/main/LICENSE"><img height="20" src="https://img.shields.io/github/license/same-sama/ukihashi?style=flat-square&color=059669&labelColor=f3f4f6" alt="MIT License" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-111827?style=flat-square&labelColor=f3f4f6" alt="macOS" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/Windows-x64%20(experimental)-111827?style=flat-square&labelColor=f3f4f6" alt="Windows x64" /></a>&nbsp;<a href="https://discord.com/channels/1242360115844354068/1242360115844354071"><img height="20" src="https://img.shields.io/badge/Discord-Join%20Chat-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a></p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-bridge-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-bridge-light.png" />
  <img alt="Ukihashi — Floating Bridge connecting multiple AI desktop GUIs" src="./docs/assets/hero-bridge-light.png" width="100%" />
</picture>

</div>

---

## A Note from the Author

> This app was born out of a simple feeling: **I don't really trust any single AI model on its own.**
>
> Because of that, Ukihashi's biggest convenience is **connecting multiple desktop GUI tools to collaborate in the same room**—letting different models inspect, challenge, and build alongside each other. For other advanced agent-orchestration features, dedicated frameworks out there are probably stronger!
>
> I've tried to keep the UI as effortless as possible with almost zero learning curve. If anything feels clunky, confusing, or inconvenient, please let me know on [Discord](https://discord.com/channels/1242360115844354068/1242360115844354071) or [GitHub Issues](https://github.com/same-sama/ukihashi/issues).

---

## How Multi-GUI Collaboration Works

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/multi-gui-collab-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/multi-gui-collab-light.png" />
    <img alt="Multi-GUI cross-checking with isolated Git worktrees" src="./docs/assets/multi-gui-collab-light.png" width="100%" />
  </picture>
</div>

<br />

| Connection Mode | Supported Tools | How It Connects |
| :--- | :--- | :--- |
| **Desktop & External Windows** | Cursor, Google Antigravity, TRAE, Qoder, Codex.app, Claude Desktop, Windsurf, custom GUIs | Copy the Ukihashi terminal prompt into your existing conversation, or use native MCP if configured. |
| **Local CLI** | Claude Code, OpenAI Codex (`App Server` / `CLI`), Gemini CLI, OpenCode, DeepSeek Harness, ACP CLIs | Start a managed conversation, join from a running terminal, or resume a saved chat. |
| **Model APIs** | OpenAI-compatible endpoints, Anthropic Claude, Gemini API | Bring your own API key (encrypted via OS `safeStorage` / Keychain) |

Choose a **Local CLI** option based on the original conversation.

- **New session** starts a fresh managed conversation in the room directory when work arrives.
- **Join from terminal** keeps the current chat, directory, branch and uncommitted edits. Pick a member name and queue the prompt in the original AI chat or send it at a natural break. The AI needs local command access. Ukihashi does not launch a second agent.
- **Resume history** lists recent local Codex and Claude Code conversations. Ukihashi cannot detect whether an external terminal is still working. Close the original chat first. The first assignment attempts to resume the conversation in the room directory. Running commands and uncommitted changes are not transferred.

For local desktop windows, both the terminal prompt and native MCP support two ways to join.

- **New conversation** uses the room directory and follows its Git worktree settings.
- **Existing conversation** keeps the current directory, branch and uncommitted changes. Queue the prompt in the external app or wait for a natural break. Chat history stays private. A one-time progress update is optional. Use `read` to check messages without taking tasks and `wait` to start listening after the original work finishes.

**Multiple conversations in the same app** can join one room as `Codex`, `Codex 2` and so on. To reconnect, use the original member’s resume prompt. To move a member to a different conversation, choose **Copy takeover prompt** from its menu. The prompt expires in 10 minutes. The previous key stops working when the new conversation joins.

---

## Highlights

- **Effortless Multi-GUI Rooms** — Keep using the desktop AI apps you already have open, and bridge them into a single shared room with `@mention` handoff (Peer mode) or drag-a-crown Lead → Worker delegation (Coordinator mode), paired with a streamlined `+` composer (files & folders, mentions, task references, agent controls) and on-device macOS 26 dictation.
- **Per-Turn Change Tracking & Safe Undo** — Automatically records file edits (`+additions / -deletions`) for each agent turn, lets you inspect per-file diffs inline, and atomically undoes a single turn with conflict checks so other agents' or your own later edits stay untouched.
- **Calm Workspace, Thread Pane & Rich Media Preview** — Quiet Light/Dark Tahoe-inspired interface featuring a dedicated **Thread** side pane, Codex-style left scroll rail for long rooms, titlebar back/forward navigation and quick search, plus built-in previews for Markdown, code, images, video, audio, and PDFs via `ukihashi-media://` Range streaming.
- **Git Worktree Isolation & Visual Diff Review** — Bind any local Git repository to give each agent its own branch and worktree (`.ukihashi/worktrees/`), keep branch/worktree controls accessible in **Runs** even when a room is idle, catch cross-branch file overlaps early, leave inline Diff feedback, and Squash / Merge cleanly back to `main`.
- **Tasks, Project History & Token Tracking** — Track active tasks on the board or drawer, browse a read-only cross-room **Project History** timeline, and see per-task and per-member token & cost usage.
- **Decision Gates & Approval Guardrail** — Agents can pause with structured multi-choice Decision Gate cards before irreversible calls. Risk-tiered command checks (`low` / `medium` / `high` / `critical`) and worktree-boundary enforcement natively intercept **Codex App Server**, **ACP** permission callbacks, **API (`exec_guarded`)**, and **MCP (`ukihashi_exec_guarded`)**; standalone CLIs and external desktop GUI windows keep their own native permission/sandbox policies.
- **Fast Native Storage & Cross-Machine Remote Bridge** — Powered by native `node:sqlite` WAL storage (with automatic `sql.js` fallback), paginated room snapshots, and per-locale lazy bundles for low memory usage, plus optional cross-machine collaboration with isolated guest identity, one-time pairing codes, and strict OAuth 2.1 (PKCE `S256`).

---

## Download & Quick Start

### macOS Prebuilt Release

Download the latest `.dmg` (or `.zip`) from [**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest):

- **Apple Silicon (M1–M4)**: `Ukihashi-*-mac-arm64.dmg`
- **Intel Mac**: `Ukihashi-*-mac-x64.dmg`

> [!NOTE]
> Community macOS packages use an ad hoc signature. Verify downloads against `SHA256SUMS.txt` in the release. On-device dictation requires macOS 26+.

### Windows Prebuilt Release (Experimental)

Download the unsigned NSIS installer from [**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest):

- **Windows x64**: `Ukihashi-*-win-x64.exe`

> [!NOTE]
> Verify the installer against `SHA256SUMS.txt` before installing. Native dictation is macOS-only, and some terminal or CLI agent integrations may require a Unix shell.

### Build from Source

Requires **Node.js 22+** (recommended for native `node:sqlite`; Node.js 20 is supported via `sql.js` fallback).

```bash
git clone https://github.com/same-sama/ukihashi.git
cd ukihashi
npm install

npm run dev          # Vite + Electron development mode
npm test             # Run Vitest suite
npm run build        # Typecheck + renderer + Electron/MCP/Hook bundles
npm start            # Launch the built desktop app
npm run package:win  # Windows x64 (NSIS)
npm run package:mac  # Package macOS .dmg & .zip into release/
```

---

## Security & Privacy

- **Loopback Bearer Auth & Anti-Rebinding** — All local HTTP & Streamable MCP routes (except `/api/health`) require `Authorization: Bearer <token>`. Local tokens (`uki_local_...`) are loopback-only, cross-origin browser requests (`Origin` / `OPTIONS`) and `?token=` query params are rejected, and Host headers are verified.
- **Strict OAuth 2.1 + PKCE `S256`** — Remote OAuth rejects unregistered `client_id`, enforces exact `redirect_uri` allowlist matching and `S256` PKCE verification, and binds token exchanges to both `client_id` and `redirect_uri`.
- **Fail-Closed Secret Storage** — Saved API keys are encrypted via OS `safeStorage` / Keychain and refuse silent plaintext downgrade if encryption is unavailable.
- **Strict `ukihashi-media://` Path Authorization** — Local image, video, audio, and PDF previews stream only from authorized room, worktree, and attachment roots, rejecting symlink escapes and sensitive dotfiles (`.env`, `.git`).
- **Sandboxed Electron Renderer** — Runs with `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, plus `will-navigate` and `will-attach-webview` guards.
- **Clean First Launch** — Starts completely empty with zero bundled personal data or hardcoded demo rooms; all data stays local on your machine.

---

## Contact & Feedback

Have an idea, hit a rough edge in the UI, or just want to chat about multi-agent workflows? Reach out anytime:

- **Discord**: [Join the conversation](https://discord.com/channels/1242360115844354068/1242360115844354071)
- **GitHub Issues**: [Open a bug report or feature request](https://github.com/same-sama/ukihashi/issues)

---

<div align="center">
  <sub>MIT License · Built with care for calmer multi-AI collaboration</sub>
</div>
