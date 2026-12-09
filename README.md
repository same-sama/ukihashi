# Ukihashi (浮橋)

轻量级桌面端多 Agent A2A 协作与审批工作台（Electron + React + TypeScript + SQLite），支持 **OpenAI Codex**、**Google Antigravity**、**Claude Code** 及各类 MCP / ACP / CLI / API Agent 在同一工作区协作。

## 核心能力

- **多协议 Agent 接入**：
  - **外部窗口 · MCP**：内置本地 Streamable MCP 网桥与 `ukihashi_wait_for_turn` 静默长持，支持一键配置 Codex、Antigravity 等原生桌面窗口。
  - **自动托管 · CLI / App Server / ACP**：支持 Codex App Server、通用 ACP、Codex CLI、Antigravity CLI、Claude CLI 及自定义 CLI，按需启动与免切窗续聊。
  - **API Key 模式**：直接接入 OpenAI 兼容 API 或 Gemini API。
- **两种协作机制**：
  - **平级模式 (Peer)**：支持 `@点名唤醒`、自动轮转与全员广播。
  - **主控模式 (Coordinator)**：可拖拽皇冠指定主控 Lead 拆解任务（支持自动入看板）、派发 Worker、发起拍板确认卡并汇总交付。
- **任务看板与右侧工作区**：内置紧凑任务抽屉与完整 5 列看板（支持拖拽流转、快捷派发）、工作区文件树与 Markdown/代码预览、内置交互式终端。
- **Git Worktree 隔离与 Diff 评审**：绑定本地仓库后为每个 Agent 创建独立分支与 Worktree（`.ukihashi/worktrees/`），自动检测跨分支文件重叠冲突，支持桌面端逐文件 Diff 批注与一键 Squash / Merge 合入。
- **执行审批护栏**：命令风险分级（`low` / `medium` / `high` / `critical`），拦截高危命令与 Worktree 越界操作，并在桌面端与系统通知等待人工批准、微调命令或拒绝。护栏原生接管 **Codex App Server**、**ACP** 权限回调，以及 **API Key (`exec_guarded`)** 与 **MCP (`ukihashi_exec_guarded`)** 通道；独立 CLI 与外部桌面端窗口直接执行的本地命令由各工具自身权限/沙箱机制管控。
- **跨机联机 (Remote Bridge)**：支持开启远端只读/协作接入与独立 Token 轮换。

## 开发与运行

```bash
npm install
npm run dev        # 启动 Vite + Electron 开发模式
npm test           # 运行 Vitest 自动化测试
npm run build      # TypeScript 检查 + 前端构建 + Electron/MCP/Hook 打包
npm start          # 运行构建后的桌面端
```

## 打包分发 (GitHub Releases)

```bash
npm run package:mac
```

产物将输出到 `release/`（`.dmg` 与 `.zip`，免 App Store 签名，包含完整 `Ukihashi.app` 图标、名称与原生菜单）。

## 安全说明

- **全接口 Bearer Token 鉴权**：本地 HTTP 与 Streamable MCP 端口的所有业务接口（除 `/api/health`）均需携带 `Authorization: Bearer <token>`（或 `X-Ukihashi-Token`）。本地 Token（`uki_local_...`）仅限本机回环地址访问；远端 Token（`uki_...`）仅在开启 Remote Bridge 后有效，且强制按远端访客隔离。
- **禁用浏览器跨源与 URL Token**：拒绝携带 `Origin` 头的浏览器跨源请求及 `OPTIONS` 预检，并禁用 `?token=` 查询参数传参。
- **防身份冒充与熔断保护**：所有经由 HTTP / MCP 发送的消息固定为 `agent` 身份，禁止使用保留署名重置自动回合熔断；带最大连续回合熔断、人工拍板门控与一键急停。
- **OAuth 2.1 严格校验与安全凭据存储**：跨机 OAuth 强制校验已注册 `client_id`、精确 `redirect_uri` 白名单及 PKCE `S256`，拒绝未注册客户端与任意回调地址；API Key 经由系统安全存储（`safeStorage` / Keychain）加密落盘，加密不可用时直接拒绝明文降级写入。
- **渲染进程沙箱隔离**：Electron 窗口启用 `contextIsolation`、`sandbox: true`、`nodeIntegration: false` 与 `will-navigate` / `will-attach-webview` 导航拦截。

## License

[MIT](./LICENSE)
