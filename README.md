# Nodi

Nodi は、Web サイトやアプリの画面をデザインするデスクトップエディタです。キャンバスで画面を組み立て、幅を変えたときのレイアウトや、ホバーやスクロールに合わせた動きをプレビューできます。デザインは画像も含めてローカルの `.nodi` ファイルに保存します。

## インストールして試す

[GitHub Releases の最新版](https://github.com/HMasataka/Nodi/releases/latest)から、使っている環境に合うファイルをダウンロードしてインストールします。

| 環境                   | ダウンロードするファイル                        |
| ---------------------- | ----------------------------------------------- |
| macOS（Apple Silicon） | `aarch64.dmg` で終わるファイル                  |
| Windows（x64）         | `x64-setup.exe` で終わるファイル、または `.msi` |

最初は、架空のデザインスタジオのホームページで自動レイアウトと配色を試してみましょう。

1. [studio.nodi](samples/studio.nodi) を GitHub の「Download raw file」で保存し、Nodi の「開く」から選びます。
2. 「Studio / ホームページ」フレームを選び、目のアイコンでプレビューを開きます。幅を 1440 から 1024 に変えると、横に並んだカードが画面幅に合わせて縮みます。
3. `Esc` で編集に戻り、パレットの「アクセント」の色を変えます。見出しの「moves」とボタンの色が一緒に変わります。
4. 画面を画像で共有するには、フレームを選び、プロパティのメニューから「PNG に書き出す」か「SVG に書き出す」を選びます。

[サンプル一覧](samples/README.md)には、同じ設定画面をライト・ダークで並べた例や、SVG を編集可能なパスとして取り込む例もあります。

## デザインを編集する

- **配置を調整する** — フレームにテキスト、図形、画像、パスを配置します。自動レイアウトでは、子要素を親の幅に合わせたり、内容に合わせてフレームを伸縮させたりできます。
- **部品を使い回す** — ボタンなどをコンポーネントとして定義し、配置した場所ごとに属性の組み合わせを選べます。文言や色だけを個別に上書きすることもできます。
- **動きを確認する** — 読み込み時、クリック時、ホバー時、スクロール時のアニメーションを設定し、タイムラインで途中の状態を確認できます。プレビューでは、実際に操作して動きや画面の切り替えを試せます。
- **設計の意図を残す** — 要素に注記を付けると、プロパティパネルや MCP から読み返せます。

`.nodi` は [JSON 形式の文書](docs/document-format.md)です。異常終了後に復元データが残っている場合は、次回起動時に「編集を復元」を選べます。復元した文書は未保存の状態で開くので、保存先を選び直してください。

[ショートカット](docs/shortcuts.md) · [複数選択](docs/multi-selection.md) · [PNG 書き出し](docs/export-png.md) · [SVG 書き出し](docs/export-svg.md) · [編集履歴](docs/revision-history.md) · [保存と復元](docs/recovery.md)

## AI クライアントから操作する

MCP 対応の AI クライアントから、起動中の Nodi で開いている文書を読み取ったり編集したりできます。保存前の文書も対象です。

1. [Node.js](https://nodejs.org/) 22.18 以降をインストールします。
2. Nodi を起動し、クライアントに `node` でアプリに同梱した `nodi-mcp.mjs` を実行するサーバーを登録します。ファイルは、Windows ではアプリ（`nodi.exe`）と同じフォルダ、macOS では `Nodi.app/Contents/Resources` にあります。
3. `list_instances` で文書を確認し、`instanceId` と `documentSessionId` を `select_instance` に渡します。起動中のアプリが 1 つでも選択が必要です。

設定例、WSL から Windows 版につなぐ方法、各ツールの使い方は [MCP 接続ガイド](docs/mcp.md)を参照してください。

## 開発

### ソースから起動する

macOS と Linux では、[Nix](https://nixos.org/) の flakes を有効にして、リポジトリのルートで次を実行します。macOS では Xcode Command Line Tools も必要です。

```sh
nix develop
pnpm install --frozen-lockfile
pnpm tauri dev
```

[flake.nix](flake.nix) で Node.js 24、pnpm、Rust、Linux 用の GTK・WebKitGTK などを用意します。direnv と nix-direnv を導入済みなら、`nix develop` の代わりに `direnv allow` を使えます。

`pnpm tauri dev` は Vite も起動します。ブラウザで UI だけを確認する場合は `pnpm dev` を使います。ファイルの読み書きや MCP 接続の確認にはデスクトップアプリが必要です。

### テストとビルド

リポジトリのルートで実行します。`pnpm build` は lint、アプリとテストの型チェック、Vite のビルドを順に実行します。

```sh
pnpm test          # Vitest
pnpm test:browser  # 編集画面と PNG の見た目を WebKit で比べる（初回は pnpm exec playwright install webkit）
pnpm unused        # 使われていないファイル・export・依存を探す
pnpm build         # フロントエンド
pnpm build:app     # 配布用アプリ（pnpm build と MCP サーバーの同梱を含む）
```

Rust のチェックは `src-tauri/` で実行します。

```sh
cargo fmt --check
cargo test --locked --lib
cargo clippy --locked --all-targets -- -D warnings
```

### コードの構成

| 場所                                                         | 役割                                                                     |
| ------------------------------------------------------------ | ------------------------------------------------------------------------ |
| [src/pages/editor/](src/pages/editor/)                       | React / TypeScript で作ったエディタの画面と操作                          |
| [src/document/](src/document/)                               | 文書のデータ構造、編集処理、レイアウト、アニメーション                   |
| [src/rendering/](src/rendering/)・[src/export/](src/export/) | 描画と書き出し                                                           |
| [src/persistence/](src/persistence/)・[src/ipc/](src/ipc/)   | 文書の保存・復元とデスクトップ側との通信                                 |
| [src/agent/](src/agent/)・[scripts/](scripts/)               | エディタを操作する処理と MCP サーバー                                    |
| [src-tauri/src/](src-tauri/src/)                             | Tauri v2 / Rust によるファイルの読み書き・変更監視、MCP 接続、画面の撮影 |

各機能の配置は[フロントエンドの構成](docs/architecture/frontend.md)を参照してください。描画機能を追加するときは、[サンプル](samples/)も更新します。

## リリース

1. [package.json](package.json) と [src-tauri/Cargo.toml](src-tauri/Cargo.toml) のバージョンを揃え、[src-tauri/Cargo.lock](src-tauri/Cargo.lock) にも反映します。Tauri は `package.json` のバージョンを参照します。
2. 変更を `main` に取り込んだら、リリースするコミットに `v` とバージョンをつなげたタグ（例：`v0.2.0`）を付けて push します。
3. [Release ワークフロー](.github/workflows/release.yml)が、タグと `package.json`・`Cargo.toml` のバージョンの一致を確認します。macOS と Windows の両方でビルドが成功すると、GitHub Releases に自動で公開されます。片方でも失敗すると、下書きのまま残ります。
4. [Releases](https://github.com/HMasataka/Nodi/releases) で、新しいバージョンが「Latest」になり、macOS の `.dmg` と Windows の `.exe`・`.msi` が付いていることを確認します。
