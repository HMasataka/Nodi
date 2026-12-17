# Nodi

Nodi は、Web ページやアプリの画面を作るデスクトップデザインエディタです。キャンバスでレイアウトを組み、画面幅を変えたときの見え方やアニメーションを確認できます。デザインはローカルの `.nodi` ファイルに保存し、フレーム単位で PNG に書き出せます。

[ダウンロード](https://github.com/HMasataka/Nodi/releases/latest) · [サンプル](samples/README.md) · [MCP 連携](docs/mcp.md) · [ソースから起動する](#ソースから起動する)

## インストール

[GitHub Releases](https://github.com/HMasataka/Nodi/releases/latest) の **Assets** から、環境に合うファイルをダウンロードしてインストールします。

| 環境 | インストーラー |
| --- | --- |
| macOS（Apple Silicon） | `.dmg` |
| Windows（x64） | `-setup.exe` または `.msi` |

## サンプルを開いて PNG に書き出す

1. インストーラーと同じリリースの **Source code (zip)** をダウンロードして展開します。サンプルを試すだけならビルドは不要です。
2. Nodi のファイルメニューで「開く…」を選び、展開したフォルダーの `samples/studio.nodi` を開きます。架空のデザインスタジオのトップページが表示されます。
3. 「Studio / ホームページ」フレームを選び、目のアイコンでプレビューを開きます。幅を 1440 px から 1024 px に切り換えると、横並びのカードが幅に合わせて縮む様子を確認できます。
4. `Esc` で編集に戻ります。同じフレームを選択した状態で、右側のプロパティの「⋯」から「PNG に書き出す」を選び、保存先を指定します。

## 主な機能

以下は開発版（`main`）の機能です。配布版にはまだ含まれていないものがあります。

- **描画と編集**：無限キャンバスにテキスト・図形・画像・アイコンを配置できます。ペンツールでベジェ曲線を描いたり、対応する SVG のパスを取り込んで編集したりできます。
- **自動レイアウト**：要素を縦・横に並べ、余白・間隔・揃え方を指定できます。幅や高さは固定するほか、親フレームや内容に合わせられます。
- **コンポーネントとテーマ**：共通のボタンやカードを配置し、文言や中身を個別に差し替えられます。MCP でフレームごとにテーマを設定すると、同じ画面のライト・ダーク表示を並べて比較できます。
- **アニメーション**：読み込み・ホバー・スクロールをきっかけに動くアニメーションをキーフレームで設定し、タイムラインで確認できます。
- **ローカル保存**：`.nodi` は画像やフォントを埋め込める JSON ファイルです。外部で更新されたときは、未保存の編集がなければ自動で再読み込みし、編集が残っていれば確認を表示します。

## MCP で操作する

外部の AI クライアントから、起動中の Nodi の文書構造を調べたり、要素を追加・移動したりできます。[接続手順](docs/mcp.md)に沿ってクライアントに `scripts/mcp-server.ts` を登録し、操作対象のウィンドウと文書を選びます。変更は Nodi 上で確認して保存します。

## ソースから起動する

Nodi は Tauri v2、React、TypeScript、Rust で実装されています。

1. リポジトリを取得します。

   ```sh
   git clone https://github.com/HMasataka/Nodi.git
   cd Nodi
   ```

2. 開発環境を用意します。

   - **Nix を使う場合（macOS / Linux）**：`nix develop` を実行します。[direnv](https://direnv.net/) と [nix-direnv](https://github.com/nix-community/nix-direnv) を導入済みなら、代わりに `direnv allow` を使えます。macOS では別途 Xcode Command Line Tools が必要です。
   - **手動で用意する場合**：[package.json](package.json) に指定された Node.js（22.18.0 以上）と pnpm、Rust、OS ごとの [Tauri のビルド要件](https://v2.tauri.app/start/prerequisites/)を揃えます。

3. 依存関係をインストールし、デスクトップアプリを起動します。

   ```sh
   pnpm install --frozen-lockfile
   pnpm tauri dev
   ```

| コマンド | 用途 |
| --- | --- |
| `pnpm dev` | ブラウザで UI を確認する。ファイルの開閉・保存や MCP 接続にはデスクトップ版が必要。 |
| `pnpm test` | Vitest で TypeScript のテストを実行する。 |
| `pnpm lint` | `throw` 文の禁止など、コードの規約を確認する。 |
| `pnpm build` | lint・型チェックを実行し、フロントエンドをビルドする。 |
| `pnpm tauri build` | 配布用のデスクトップアプリをビルドする。 |

Nix の開発環境では Kache が有効です。worktree ごとに `src-tauri/target/` を分けたまま Rust のビルド成果物を再利用できます。再利用状況は `kache stats --last-build` で確認できます。

## ドキュメント

- 操作：[ショートカット](docs/shortcuts.md)、[複数選択](docs/multi-selection.md)、[PNG 書き出し](docs/export-png.md)
- 保存：[`.nodi` のファイル形式](docs/document-format.md)、[異常終了からの復元](docs/recovery.md)、[リビジョン履歴](docs/revision-history.md)
- 開発：[フロントエンドの構成](docs/architecture/frontend.md)、[UI デザイン](designs/README.md)、[サンプルの更新方法](samples/README.md#更新ルール)
