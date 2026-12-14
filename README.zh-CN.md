<div align="center">

<img src="./public/ukihashi.png" width="76" height="76" alt="Ukihashi 浮橋 Logo" />

# Ukihashi · 浮橋

**轻量级桌面端多 Agent 协作工作台 —— 把你常用的多个 AI 桌面端 GUI、本机 CLI 与模型 API 桥接到同一个房间里协同工作。**

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md"><strong>简体中文</strong></a> ·
  <a href="./README.ja.md">日本語</a>
</p>

<p align="center"><a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/github/v/release/same-sama/ukihashi?style=flat-square&color=111827&labelColor=f3f4f6" alt="Latest Release" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/blob/main/LICENSE"><img height="20" src="https://img.shields.io/github/license/same-sama/ukihashi?style=flat-square&color=059669&labelColor=f3f4f6" alt="MIT License" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-111827?style=flat-square&labelColor=f3f4f6" alt="macOS" /></a>&nbsp;<a href="https://discord.com/channels/1242360115844354068/1242360115844354071"><img height="20" src="https://img.shields.io/badge/Discord-交流反馈-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a></p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-bridge-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-bridge-light.png" />
  <img alt="Ukihashi 浮橋 —— 连接多个 AI 桌面端 GUI 的协作桥" src="./docs/assets/hero-bridge-light.png" width="100%" />
</picture>

</div>

---

## 作者的话

> 这个软件诞生的想法，来自于**我没办法完全信任单一模型的能力**。
>
> 所以 Ukihashi 最大的便利，就是**把多个桌面端 GUI 直接连起来协同工作**——让不同模型互相交叉检查、讨论方案、各自推进。至于其他更重度的 Agent 编排功能，应该没有专门做 Agent 协作的那些工具厉害吧！
>
> UI 我尽量做得顺手、直观，功能也没什么学习成本。如果使用过程中有任何不顺手、不方便的地方，非常欢迎直接通过 [Discord](https://discord.com/channels/1242360115844354068/1242360115844354071) 或 [GitHub Issues](https://github.com/same-sama/ukihashi/issues) 告诉我。

---

## 多 GUI 协同工作流

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/multi-gui-collab-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/multi-gui-collab-light.png" />
    <img alt="多桌面端 GUI 交叉评审与 Git Worktree 隔离合入" src="./docs/assets/multi-gui-collab-light.png" width="100%" />
  </picture>
</div>

<br />

| 接入方式 | 支持的工具 | 接入体验 |
| :--- | :--- | :--- |
| **桌面端 / 外部窗口** | Cursor、Google Antigravity、Qoder、Codex.app、Claude 桌面端、Windsurf 及自定义外部窗口 | 将 Ukihashi 终端指令粘贴到已有对话中，无需配置 MCP。已配置 MCP 的窗口也可选择原生 MCP。 |
| **本机 CLI** | Claude Code、OpenAI Codex（`App Server` / `CLI`）、DeepSeek Harness、各类 ACP CLI | 新建托管会话、接入当前终端会话，或从本机历史续聊。 |
| **模型 API** | OpenAI 兼容端点、Gemini API | 填入自有 API Key 即可加入房间（经系统安全存储加密落盘） |

在「本机 CLI」中，根据原会话是否还在使用来选择。

- **新建会话**由 Ukihashi 托管。收到任务后，在房间分配的目录中开始空白对话。
- **接入当前会话**适合仍在工作的终端 AI。填写成员名，将指令排队发送到原 AI 对话中，或等当前步骤完成再粘贴。需要 AI 能执行本机命令。原会话沿用当前目录和分支，保留未提交修改，不会另启一个 AI。
- **恢复历史对话**列出近期的本机 Codex 和 Claude Code 对话。Ukihashi 无法判断外部终端是否仍在工作，请先关闭原会话。加入后，首次执行任务时尝试恢复对话，运行中的命令和未提交修改不会自动迁移。

在「桌面端 / 外部窗口」的「本机窗口」中，终端指令和原生 MCP 都支持两种加入方式。

- **新会话**使用房间分配的目录，按房间设置创建 Git Worktree 并接收任务。
- **已有会话**保留原目录、分支和未提交修改。若外部应用正在运行，请把指令排队发送，或等当前步骤完成再粘贴。加入时不自动同步原聊天记录。可选择在工作间隙分享一次简短进度。用 `read` 查看消息不会领取任务，原任务结束后可用 `wait` 主动监听。

**同一应用的多个会话**可以同时加入一个房间，系统会自动分配 `Codex`、`Codex 2` 等名称。断线后从原成员处复制续听指令。要换到另一段对话，请在该成员的更多操作中选择「复制接管指令」。指令 10 分钟内有效，新会话接入成功后原凭证失效。

---

## 核心特性

- **多桌面端 GUI 无缝拼桌** — 不用放弃你顺手的桌面端 AI 工具，直接把开着的多个窗口拉进同一个房间，支持 **平级模式（Peer）** `@点名交棒` / 自动轮转，以及 **主控模式（Coordinator）** 拖拽皇冠指定 Lead 拆解任务并调度队友。
- **Git Worktree 隔离与可视化 Diff 评审** — 绑定本地 Git 仓库后，为每位成员分配独立分支与 Worktree（`.ukihashi/worktrees/`），提前检测跨分支文件重叠冲突，支持逐文件 Diff 批注与一键 Squash / Merge 合入。
- **任务管理、项目历史与 Token 用量统计** — 右侧栏支持 `任务 | 项目历史` 切换：已完成任务自动锁定为只读归档记录，跨房间聚合同一项目的历史交付物，并记录每个任务与每位成员的 Token 消耗及估算费用。
- **结构化拍板确认卡（Decision Gate）** — 遇到关键架构或方案分歧时，Agent 可暂停并弹出多选确认卡等待人类拍板。
- **执行审批护栏** — 命令风险四级分类（`low` / `medium` / `high` / `critical`）与 Worktree 路径越界检测，高危命令等待人工批准、微调或拒绝。原生接管 **Codex App Server**、**ACP** 权限回调、**API (`exec_guarded`)** 与 **MCP (`ukihashi_exec_guarded`)**；独立 CLI 与外部桌面端窗口的本地命令仍由各工具自身原生权限/沙箱管控。
- **跨电脑联机（Remote Bridge）** — 可选开启跨机协作，提供独立远端访客隔离、一次性配对码与严格 OAuth 2.1（PKCE `S256`）接入。

---

## 下载与快速开始

Windows x64（实验版）：从 [Releases](https://github.com/same-sama/ukihashi/releases/latest) 下载未签名的 `*-win-x64.exe` 安装包，并对照 `SHA256SUMS.txt` 核验。原生听写仅支持 macOS 26 及以上版本，部分集成可能需要 Unix Shell。

### macOS 安装包

前往 [**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest) 下载最新版本：

- **Apple Silicon**：下载 `Ukihashi-*-mac-arm64.dmg`
- **Intel Mac**：下载 `Ukihashi-*-mac-x64.dmg`

> [!NOTE]
> 社区 macOS 构建使用临时签名。下载后可对照发布页的 SHA256SUMS.txt 核验文件。

### 从源码运行与构建

需要 **Node.js 20+**。

```bash
git clone https://github.com/same-sama/ukihashi.git
cd ukihashi
npm install

npm run dev          # 启动 Vite + Electron 开发模式
npm test             # 运行 Vitest 自动化测试
npm run build        # TypeScript 检查 + 前端构建 + Electron/MCP/Hook 打包
npm start            # 运行构建后的桌面端
npm run package:win  # Windows x64 (NSIS)
npm run package:mac  # 打包 macOS .dmg 与 .zip 到 release/
```

---

## 安全与隐私说明

- **本地鉴权与防重绑定**：本地 HTTP 与 Streamable MCP 业务接口（除 `/api/health`）均强制校验 `Authorization: Bearer <token>`；本地 Token（`uki_local_...`）仅限本机回环地址，拒绝浏览器 `Origin` / `OPTIONS` 跨源与 `?token=` 查询参数，并校验 `Host` 头。
- **严格 OAuth 2.1 + PKCE `S256`**：跨机 OAuth 强制要求已注册 `client_id`、精确匹配 `redirect_uri` 白名单并校验 `S256` PKCE，换取 Token 时严格绑定 `client_id` 与 `redirect_uri`。
- **凭据加密绝不静默降级**：API Key 经系统 `safeStorage` / Keychain 加密保存，若系统安全存储不可用则直接拒绝明文写入。
- **渲染进程沙箱隔离**：Electron 主窗口启用 `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`，并拦截非同源跳转与 `<webview>` 挂载。
- **纯本地空白起步**：首次打开为干净空状态，不包含任何硬编码示例房间或他人数据，全部数据仅保存在你本机。

---

## 联系方式与反馈

使用中有任何不顺手的地方、功能建议或想交流多模型协作玩法，欢迎随时联系我：

- **Discord**：[前往频道交流](https://discord.com/channels/1242360115844354068/1242360115844354071)
- **GitHub Issues**：[提交问题或建议](https://github.com/same-sama/ukihashi/issues)

---

<div align="center">
  <sub>MIT License · 愿每一次多模型协作都更轻松可靠</sub>
</div>
