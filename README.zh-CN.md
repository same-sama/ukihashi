<div align="center">

<img src="./public/ukihashi.png" width="72" height="72" alt="Ukihashi 浮橋 Logo" />

# Ukihashi · 浮橋

**把你常用的多个 AI 桌面端 GUI、本机 CLI 与模型 API 桥接到同一个房间里协同工作。**

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a> ·
  <a href="./README.ja.md">日本語</a>
</p>

<p align="center">
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/github/v/release/same-sama/ukihashi?style=flat-square&color=111827&labelColor=f3f4f6" alt="Latest Release" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/blob/main/LICENSE"><img height="20" src="https://img.shields.io/github/license/same-sama/ukihashi?style=flat-square&color=059669&labelColor=f3f4f6" alt="MIT License" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-111827?style=flat-square&labelColor=f3f4f6" alt="macOS" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/Windows-x64%20(experimental)-111827?style=flat-square&labelColor=f3f4f6" alt="Windows x64" /></a>&nbsp;
  <a href="https://discord.com/channels/1242360115844354068/1242360115844354071"><img height="20" src="https://img.shields.io/badge/Discord-交流反馈-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/showcase-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/showcase-light.png" />
  <img alt="Ukihashi 桌面工作台" src="./docs/assets/showcase-light.png" width="100%" />
</picture>

</div>

---

> **为什么做 Ukihashi？** 因为我没办法完全信任单一模型的能力。Ukihashi 最大的便利就是把你原本开着的多个 AI 桌面窗口拉进同一个房间，让不同模型交叉检查、争论方案、各自推进，几乎零学习成本。有任何不顺手的地方欢迎在 [Discord](https://discord.com/channels/1242360115844354068/1242360115844354071) 或 [GitHub Issues](https://github.com/same-sama/ukihashi/issues) 告诉我。

---

## 协同方式

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/bridge-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/bridge-light.png" />
    <img alt="Ukihashi 多 Agent 桥接架构" src="./docs/assets/bridge-light.png" width="100%" />
  </picture>
</div>

<br />

| 接入方式 | 支持的工具 | 接入体验 |
| :--- | :--- | :--- |
| **桌面端 GUI** | Cursor、Google Antigravity、Codex.app、Claude 桌面端、TRAE、Qoder、Windsurf | 复制一句口令粘贴进已有对话，或通过原生 MCP 接入 |
| **本机 CLI** | Claude Code、OpenAI Codex（`App Server` / `CLI`）、Gemini CLI、OpenCode、ACP CLI | 新建托管会话、接入运行中的终端，或从历史会话续聊 |
| **模型 API** | OpenAI、Anthropic Claude、Gemini、DeepSeek 及各类 OpenAI 兼容端点 | 填入自有 API Key（系统 Keychain 加密存储） |

---

## 核心特性

- **多 GUI 无缝拼桌** — 把开着的多个 AI 桌面窗口、CLI 与 API 拉进同一房间，支持 **平级（`@提及` 交棒）** 与 **主控（Lead 拆解调度）** 双模式。
- **单轮文件变更与安全撤销** — 自动记录每轮 Agent 的文件增删统计，支持卡片内查看 Diff 并带冲突校验地原子撤销单轮修改。
- **Git Worktree 隔离交付** — 为每位成员分配独立分支与 Worktree，提前预警跨分支文件重叠，支持评审后一键 Squash / Merge 回 `main`。
- **静谧工作台与富媒体预览** — 统一 Light/Dark 质感，配备 Thread 回复侧栏、左侧滚动导览、全局搜索，以及 Markdown / 代码 / 图片 / 视频 / 音频 / PDF 内置预览。
- **拍板确认卡与审批护栏** — 关键决策前弹出结构化多选确认卡；高危命令按风险分级审批并强制限制在 Worktree 边界内。
- **纯本地优先** — 原生 `node:sqlite` WAL 存储、系统安全存储加密凭据、沙箱渲染进程、零遥测，并可选开启 OAuth 2.1 跨电脑联机。

---

## 下载与构建

前往 [**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest) 下载安装包，并对照 `SHA256SUMS.txt` 核验：

| 平台 | 安装包 | 说明 |
| :--- | :--- | :--- |
| **macOS · Apple Silicon** | `Ukihashi-*-mac-arm64.dmg` | 临时签名 · 原生离线听写需 macOS 26+ |
| **macOS · Intel** | `Ukihashi-*-mac-x64.dmg` | 临时签名 |
| **Windows x64** *(实验版)* | `Ukihashi-*-win-x64.exe` | 未签名 NSIS 安装包 · 部分 CLI 集成需 Unix Shell |

### 从源码构建

需要 **Node.js 22+**（Node.js 20 可通过 `sql.js` 回退运行）。

```bash
git clone https://github.com/same-sama/ukihashi.git
cd ukihashi && npm install

npm run dev          # 启动 Vite + Electron 开发模式
npm test             # 运行 Vitest 测试
npm run build        # 生产构建
npm run package:mac  # 打包 macOS .dmg 与 .zip
npm run package:win  # 打包 Windows x64 安装包
```

---

<div align="center">
  <a href="https://discord.com/channels/1242360115844354068/1242360115844354071">Discord</a> ·
  <a href="https://github.com/same-sama/ukihashi/issues">GitHub Issues</a> ·
  <a href="./LICENSE">MIT License</a>
</div>
