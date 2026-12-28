# テスト

`pnpm test` で Vitest により `tests/**/*.test.ts` を実行する。

## 共通ヘルパー

- 成功・失敗の検証は `tests/support/factories.ts` の `success` / `failure` を使う。
- 文書を直接組み立てるときは `document`、要素は `frame`・`rectangle`・`ellipse`・`text`・`image` を使い、変えたい値だけ上書きする。
- 複数の兄弟要素を作るときは `id` を明示する。
- フレーム1つだけを PNG に描くときは `tests/support/framePng.ts` の `renderSingleFramePng` を使う。親の並びやテーマを確かめるときは、文書を作って `renderFramePng` を呼ぶ。
- PNG 用の fake canvas やファイルアクセスのように、そのテストだけが使うヘルパーは各ファイルに置く。
- 状態の更新や effect まで確かめるフックのテストは `tests/support/renderHook.tsx` の `renderHook` で動かす（DOM は描かない）。
- 開閉や入力の途中の状態を確かめるときは、`tests/support/mount.ts` の `mount` で部品を描画し、`aria-label` で要素を探してイベントの処理を呼ぶ。位置・フォーカスの移動・イベントの伝わり方は再現しないので、それらはブラウザで確かめる。
- 編集画面のどこに何を置くか、領域どうしのつながりを確かめるときは、`tests/support/editorPage.tsx` の `openEditorPage` で画面全体を描画する。左右のパネルやキャンバスなどの各領域は、受け取った値を記録する部品に置き換えてある。
- `mount` で描いた要素どうしが同じかは `assert.ok(a === b)` で確かめる。`assert.equal` は、失敗したときに要素の中身をすべて文字にして出す。

## 画面のソースを文字列で調べない

`src/` のソースを文字列として読むテストは、動作が同じでも書き方を変えるだけで失敗する。部品を描画し、表示と操作の結果を確かめる。`src/` のパスをモジュールの読み込み以外で書くと、`pnpm lint` が止める（`scripts/no-source-text.ts`）。`App.css` を読んで色や寸法の段を確かめるテストと、`.oxlintrc.json` に挙げた、依存の向きや Rust との一致を調べるテストは例外にしている。

## 編集コマンドを増やすとき

`command-save.test.ts` は、`src/document/commands/index.ts` が公開するすべての編集コマンドを見本の文書に対して動かし、成功したら必ず保存できることを確かめる。コマンドを増やしたら `attempts` に引数を足す（足さないと失敗する）。文書に新しい種類の項目や参照を増やしたら、使う場所（要素・定義・上書き・組み合わせの差分・slot の中身）ごとに見本へ足す。

## アプリ本体との共通の値

コマンド名・イベント名・待ち時間・大きさの上限など、Rust と TypeScript の両方に書く値は `tauri-contract.test.ts` で一致を確かめる。両方に書く値を増やしたら、ここに検査を足す。登録ファイルの見本 `fixtures/instance-registration.json` は、`src-tauri/src/mcp_registry.rs` のテストも読む。
