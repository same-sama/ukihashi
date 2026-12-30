<div align="center">

<img src="./public/ukihashi.png" width="76" height="76" alt="Ukihashi 浮橋 ロゴ" />

# Ukihashi · 浮橋

**複数の AI デスクトップ GUI・ローカル CLI・モデル API をひとつのルームにつなぐ、軽量なマルチエージェント協調ワークスペース。**

<p>
  <a href="./README.md">English</a> ·
  <a href="./README.zh-CN.md">简体中文</a> ·
  <a href="./README.ja.md"><strong>日本語</strong></a>
</p>

<p align="center"><a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/github/v/release/same-sama/ukihashi?style=flat-square&color=111827&labelColor=f3f4f6" alt="Latest Release" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/blob/main/LICENSE"><img height="20" src="https://img.shields.io/github/license/same-sama/ukihashi?style=flat-square&color=059669&labelColor=f3f4f6" alt="MIT License" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/macOS-Apple%20Silicon%20%26%20Intel-111827?style=flat-square&labelColor=f3f4f6" alt="macOS" /></a>&nbsp;<a href="https://github.com/same-sama/ukihashi/releases/latest"><img height="20" src="https://img.shields.io/badge/Windows-x64%20(experimental)-111827?style=flat-square&labelColor=f3f4f6" alt="Windows x64" /></a>&nbsp;<a href="https://discord.com/channels/1242360115844354068/1242360115844354071"><img height="20" src="https://img.shields.io/badge/Discord-コミュニティ-5865F2?style=flat-square&logo=discord&logoColor=white" alt="Discord" /></a></p>

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/hero-bridge-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="./docs/assets/hero-bridge-light.png" />
  <img alt="Ukihashi 浮橋 — 複数の AI デスクトップ GUI をつなぐ架け橋" src="./docs/assets/hero-bridge-light.png" width="100%" />
</picture>

</div>

---

## 作者より

> このアプリを作ったきっかけは、**ひとつの AI モデルだけを完全には信用できない**というシンプルな実感からでした。
>
> そのため Ukihashi の一番の売りは、**複数のデスクトップ GUI をそのままつないで協調させられる手軽さ**です。それ以外の高度なエージェントオーケストレーション機能については、専門のツールの方がきっと優れていると思います。
>
> UI はできる限り迷わず使えるように工夫し、学習コストもほとんどかからない設計を目指しました。使っていて不便な点や気になることがあれば、[Discord](https://discord.com/channels/1242360115844354068/1242360115844354071) や [GitHub Issues](https://github.com/same-sama/ukihashi/issues) でぜひ気軽に教えてください。

---

## マルチ GUI 協調ワークフロー

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/multi-gui-collab-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/multi-gui-collab-light.png" />
    <img alt="複数デスクトップ GUI による相互レビューと Git Worktree 分離" src="./docs/assets/multi-gui-collab-light.png" width="100%" />
  </picture>
</div>

<br />

| 接続方式 | 対応ツール | 接続方法 |
| :--- | :--- | :--- |
| **デスクトップ / 外部窓** | Cursor、Google Antigravity、TRAE、Qoder、Codex.app、Claude デスクトップ、Windsurf、カスタム外部窓 | 既存の会話に Ukihashi のターミナルコマンドを貼り付けます。MCP を設定済みの場合はネイティブ MCP も選べます。 |
| **ローカル CLI** | Claude Code、OpenAI Codex（`App Server` / `CLI`）、Gemini CLI、OpenCode、DeepSeek Harness、各種 ACP CLI | 新規作成、使用中のターミナルから参加、保存した会話の再開に対応。 |
| **モデル API** | OpenAI 互換エンドポイント、Anthropic Claude、Gemini API | ご自身の API Key で接続（OS の `safeStorage` / Keychain で暗号化保存） |

「ローカル CLI」では、元の会話の状態に合わせて選択します。

- **新規作成**では、タスクを受け取った時点でルームが割り当てたディレクトリに新しい会話を開始します。
- **使用中の会話**では、メンバー名を指定し、元のターミナルの AI チャットに参加指示を予約送信するか、作業の区切りで貼り付けます。ローカルコマンドを実行できる AI が必要です。別の AI は起動せず、ディレクトリ、ブランチ、未コミットの変更を維持します。
- **履歴から再開**には、ローカルの Codex と Claude Code の最近の会話が表示されます。外部端末の稼働状況は確認できないため、元の会話を閉じてから参加してください。最初のタスクで会話の再開を試みます。実行中のコマンドや未コミットの変更は移行されません。

ローカルのデスクトップアプリでは、ターミナルコマンドでもネイティブ MCP でも次の二つの参加方法を選べます。

- **新しい会話**はルームが割り当てたディレクトリを使い、Git ワークツリーの設定に従います。
- **既存の会話**は元のディレクトリ、ブランチ、未コミットの変更を維持します。実行中は送信を予約するか、処理が終わってから貼り付けてください。会話履歴は自動共有されません。任意で短い進捗を一度共有できます。`read` でタスクを引き受けずにメッセージを確認し、元の作業を終えてから `wait` で待機を開始できます。

**同じアプリの複数の会話**が同じルームに参加すると、`Codex`、`Codex 2` のように名前が割り当てられます。切断時は元のメンバーから待機再開の指示をコピーしてください。別の会話に移る場合はメンバーのメニューで「引き継ぎ指示をコピー」を選びます。指示は 10 分間有効で、新しい会話が接続すると以前のキーは無効になります。

---

## 主な機能

- **複数のデスクトップ GUI をそのまま連携** — 普段開いているデスクトップ AI アプリをひとつのルームに統合。`@メンション` で引き継ぐ **Peer モード** と、王冠ドラッグでリードを指定して振り分ける **Coordinator モード** に対応。シンプルな「＋」コンポーザー（ファイル・フォルダ添付、メンション、タスク参照、メンバー設定）と macOS 26 ネイティブ音声入力も備えています。
- **ターン単位のファイル変更追跡と安全な元に戻す（Undo）** — エージェントのターンごとに編集ファイルと増減行数を自動記録。カード内でファイル別 Diff を確認でき、競合チェック付きのアトミックな Undo で他メンバーやユーザー自身の後続編集を壊さずに 1 ターン分だけ安全に取り消せます。
- **静かなワークスペース・Thread パネル・リッチメディアプレビュー** — Light/Dark を統一した Tahoe 調 UI に、専用の **Thread サイドパネル**、長文ルーム向けの左スクロールレール、タイトルバーの戻る／進むナビゲーションとクイック検索を搭載。Markdown・コード・画像・動画・音声・PDF を `ukihashi-media://` の Range ストリーミングで軽快にプレビューできます。
- **Git Worktree 分離と Diff レビュー** — ローカルリポジトリを紐づけると、各メンバーに専用ブランチと Worktree（`.ukihashi/worktrees/`）を割り当て。ルーム待機中でも「実行」パネルからブランチ／Worktree を操作でき、変更ファイルの競合検知、インライン Diff コメント、ワンクリック Squash / Merge に対応します。
- **タスク・プロジェクト履歴・トークン集計** — 右パネルで「タスク / プロジェクト履歴」を切り替え可能。完了タスクは読み取り専用アーカイブとして保存され、同一プロジェクトの複数ルームを横断して成果物やメンバー別トークン・コスト履歴を確認できます。
- **意思決定ゲートと実行承認ガードレール** — 重要な設計判断では選択肢付きの承認カード（Decision Gate）を提示。コマンドのリスク判定（`low` / `medium` / `high` / `critical`）と Worktree 境界チェックで **Codex App Server**、**ACP** 権限コールバック、**API (`exec_guarded`)**、**MCP (`ukihashi_exec_guarded`)** をネイティブに制御します（独立 CLI や外部デスクトップ窓は各ツール本来の権限・サンドボックスに従います）。
- **軽量なネイティブストレージとリモート連携** — 標準でネイティブ `node:sqlite` WAL（`sql.js` フォールバック対応）、ページ分割スナップショット、言語別遅延バンドルを採用してメモリ使用量を抑制。必要時のみ有効化できる **Remote Bridge** により、ゲスト分離・ワンタイムペアリングコード・厳格な OAuth 2.1（PKCE `S256`）で別 PC とも協調できます。

---

## ダウンロード & クイックスタート

### macOS ビルド版

[**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest) から最新版（`.dmg` / `.zip`）をダウンロードしてください：

- **Apple Silicon（M1–M4）**：`Ukihashi-*-mac-arm64.dmg`
- **Intel Mac**：`Ukihashi-*-mac-x64.dmg`

> [!NOTE]
> コミュニティ版の macOS パッケージはアドホック署名を使用します。ダウンロードしたファイルはリリースの `SHA256SUMS.txt` で検証できます。オンデバイス音声入力には macOS 26 以降が必要です。

### Windows ビルド版（試験版）

[**GitHub Releases**](https://github.com/same-sama/ukihashi/releases/latest) から未署名の NSIS インストーラーをダウンロードしてください：

- **Windows x64**：`Ukihashi-*-win-x64.exe`

> [!NOTE]
> インストール前にリリースの `SHA256SUMS.txt` で照合してください。音声入力は macOS 専用で、一部のターミナル／CLI エージェント連携には Unix シェルが必要な場合があります。

### ソースからビルド

**Node.js 22+** 推奨（ネイティブ `node:sqlite` 対応。Node.js 20 は `sql.js` フォールバックで動作します）。

```bash
git clone https://github.com/same-sama/ukihashi.git
cd ukihashi
npm install

npm run dev          # Vite + Electron 開発モード
npm test             # Vitest 自動テストを実行
npm run build        # 型チェック + フロントエンド + Electron/MCP/Hook ビルド
npm start            # ビルド済みデスクトップアプリを起動
npm run package:win  # Windows x64 (NSIS)
npm run package:mac  # macOS 向け .dmg / .zip を release/ に生成
```

---

## セキュリティとプライバシー

- **ローカル認証とリバインディング対策** — ローカル HTTP / Streamable MCP の全業務エンドポイント（`/api/health` を除く）で `Authorization: Bearer <token>` を必須化。ローカル用トークンはループバック限定とし、ブラウザのクロスオリジン要求（`Origin` / `OPTIONS`）や `?token=` クエリ送信を拒否します。
- **厳格な OAuth 2.1 + PKCE `S256`** — 未登録 `client_id` および未許可の `redirect_uri` を拒否し、`S256` PKCE とトークン交換時の厳密なバインディングを強制します。
- **暗号化保存（平文フォールバック禁止）** — API Key は OS の `safeStorage` / Keychain で暗号化保存され、暗号化が利用できない場合は平文保存を拒否します。
- **厳格な `ukihashi-media://` パス認可** — 画像・動画・音声・PDF のローカルプレビューは許可されたルーム・Worktree・添付ディレクトリ内の対象ファイルのみをストリーミングし、シンボリックリンクによる脱出や `.env`・`.git` を拒否します。
- **サンドボックス化されたレンダラー** — `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true` に加え、`will-navigate` および `will-attach-webview` のナビゲーション保護を有効化しています。
- **クリーンな初期状態** — 初回起動時は完全に空の状態で開始され、個人データや固定デモルームは同梱されません。

---

## 連絡先・フィードバック

使いにくいところや改善アイデアがあれば、いつでもお気軽にご連絡ください：

- **Discord**：[チャンネルで話しかける](https://discord.com/channels/1242360115844354068/1242360115844354071)
- **GitHub Issues**：[バグ報告・機能要望を送る](https://github.com/same-sama/ukihashi/issues)

---

<div align="center">
  <sub>MIT License · 複数 AI との協調を、もっと軽やかに</sub>
</div>
