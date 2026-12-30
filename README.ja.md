<div align="center">

<img src="./public/ukihashi.png" width="72" height="72" alt="Ukihashi 浮橋 ロゴ" />

# Ukihashi · 浮橋

**複数の AI デスクトップ GUI・ローカル CLI・モデル API を、ひとつの静かなルームにつなぐ。**

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.ja.md"><strong>日本語</strong></a>
</p>

<p align="center">
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/github/v/release/same-sama/ukihashi?style=flat-square&color=111827&labelColor=f3f4f6" alt="Latest Release" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/blob/main/LICENSE"><img height="20" src="https://img.shields.io/github/license/same-sama/ukihashi?style=flat-square&color=059669&labelColor=f3f4f6" alt="MIT License" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-111827?style=flat-square&labelColor=f3f4f6" alt="macOS" /></a>&nbsp;
  <a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/Windows-x64%20(experimental)-111827?style=flat-square&labelColor=f3f4f6" alt="Windows x64" /></a>&nbsp;
  <a href="https://discord.com/channels/1242360115844354068/1242360115844354071"><img height="20" src="https://img.shields.io/badge/Discord-コミュニティ-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a>
</p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/showcase-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/showcase-light.png" />
  <img alt="Ukihashi デスクトップワークスペース" src="./docs/assets/showcase-light.png" width="100%" />
</picture>

</div>

---

> **なぜ Ukihashi か？** ひとつの AI モデルだけを完全には信用できないからです。普段開いている複数の AI デスクトップ窓をそのままひとつのルームにまとめ、相互レビューや議論をほとんど学習コストなしで始められます。ご意見は [Discord](https://discord.com/channels/1242360115844354068/1242360115844354071) または [GitHub Issues](https://github.com/same-sama/ukihashi/issues) まで。

---

## 仕組み

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/bridge-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/bridge-light.png" />
    <img alt="Ukihashi マルチエージェント連携構成" src="./docs/assets/bridge-light.png" width="100%" />
  </picture>
</div>

<br />

| 接続方式 | 対応ツール | 参加方法 |
| :--- | :--- | :--- |
| **デスクトップ GUI** | Cursor、Google Antigravity、Codex.app、Claude デスクトップ、TRAE、Qoder、Windsurf | 既存の会話にプロンプトを貼り付け、またはネイティブ MCP で接続 |
| **ローカル CLI** | Claude Code、OpenAI Codex（`App Server` / `CLI`）、Gemini CLI、OpenCode、ACP CLI | 新規セッション起動、稼働中端末からの参加、履歴からの再開 |
| **モデル API** | OpenAI、Anthropic Claude、Gemini、DeepSeek、OpenAI 互換エンドポイント | ご自身の API Key を登録（OS Keychain で暗号化保存） |

---

## 主な機能

- **マルチ GUI 協調** — 開いているデスクトップ AI・CLI・API をひとつのルームに統合し、**Peer（`@メンション` 引き継ぎ）** と **Coordinator（リードによるタスク配分）** に対応。
- **ターン単位の Diff と安全な Undo** — エージェントのターンごとに編集ファイルを自動記録し、インライン Diff 確認と競合チェック付きのアトミックな取り消しを実行。
- **Git Worktree 分離とマージ** — メンバーごとに専用ブランチと Worktree を割り当て、競合を事前検知し、レビュー後に `main` へきれいに Squash / Merge。
- **静かな UI とリッチメディアプレビュー** — Light/Dark 対応のデスクトップ体験に、Thread パネル、スクロールレール、クイック検索、Markdown・コード・画像・動画・音声・PDF プレビューを搭載。
- **意思決定ゲートと承認ガードレール** — 不可逆な判断の前に選択肢カードを提示し、高リスクコマンドの承認制御と Worktree 境界保護を実施。
- **ローカルファースト & セキュア** — ネイティブ `node:sqlite` WAL、OS Keychain 暗号化、サンドボックス化されたレンダラー、テレメトリなし。必要時のみ OAuth 2.1 リモート連携を有効化可能。

---

## ダウンロード & ビルド

[**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest) から最新版を入手し、`SHA256SUMS.txt` で検証してください：

| プラットフォーム | パッケージ | 備考 |
| :--- | :--- | :--- |
| **macOS · Apple Silicon** | `Ukihashi-*-mac-arm64.dmg` | アドホック署名 · 音声入力は macOS 26 以降対応 |
| **macOS · Intel** | `Ukihashi-*-mac-x64.dmg` | アドホック署名 |
| **Windows x64** *(試験版)* | `Ukihashi-*-win-x64.exe` | 未署名 NSIS インストーラー · 一部連携に Unix シェルが必要 |

### ソースからビルド

**Node.js 22+** 推奨（Node.js 20 は `sql.js` フォールバックで動作）。

```bash
git clone https://github.com/same-sama/ukihashi.git
cd ukihashi && npm install

npm run dev          # Vite + Electron 開発モード
npm test             # Vitest テスト実行
npm run build        # プロダクションビルド
npm run package:mac  # macOS .dmg / .zip を生成
npm run package:win  # Windows x64 インストーラーを生成
```

---

<div align="center">
  <a href="https://discord.com/channels/1242360115844354068/1242360115844354071">Discord</a> ·
  <a href="https://github.com/same-sama/ukihashi/issues">GitHub Issues</a> ·
  <a href="./LICENSE">MIT License</a>
</div>
