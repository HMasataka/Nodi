# テスト

`pnpm test` で Vitest により `tests/**/*.test.ts` と `tests/**/*.test.tsx` を実行する。

`pnpm test:browser` は `tests/browser/**/*.browser.tsx` を WebKit で動かし、編集画面と PNG で描いた範囲と濃さが同じかを比べる。初回だけ `pnpm exec playwright install webkit` でブラウザーを用意する。要素の描き方を足したら、`parity.browser.tsx` の `CASES` に1行足す。文字の太さは OS で描き方が変わるので、CI では macOS で動かす。

## テストのための export

アプリのほかのファイルからは使わず、テストのために `export` するものには、コメントに `@internal` を付ける。付けないと `pnpm unused` が「アプリから使われていない」として失敗する。どこからも使わない `export` は、印を付けても失敗する。

## 共通ヘルパー

2 つ以上のテストが同じ形で使う準備は `tests/support/` に置く。1 つのテストだけが使うものは、そのファイルに置く。

- 成功・失敗の検証は `factories.ts` の `success` / `failure` を使う。
- 文書を直接組み立てるときは `factories.ts` の `document`、要素は `frame`・`rectangle`・`ellipse`・`path`・`text`・`image`・`icon`・`note`・`instance`、コンポーネントとパレットの色は `component`・`paletteColor` を使い、変えたい値だけ上書きする。要素に共通の項目は、アプリ本体の `newNodeAttributes` から入る。
- 複数の兄弟要素を作るときは `id` を明示する。
- 部品に渡す何もしない操作は `handlers.ts` の `noOperation`、キャンバスの要素には `canvasInteraction`、`Canvas` には `canvasProps`、`Inspector` には `inspectorHandlers`、`AssetsPanel` には `assetsPanelProps` を使う。
- 要素の種類ごとの値を読むときは `factories.ts` の `nodeOf(要素, "text")`、ないかもしれない値を読むときは `defined` を使う。どちらも、違っていればその場で失敗する。
- MCP の操作（`createAgentApi`）を確かめるときは `agentEditor.ts` の `agentEditor` で文書と履歴を用意し、結果を `document` と `history` で読む。返った要素の見た目は `styleOf`、`dispatchAgentRequest` の応答の中身は `responseData` で読む。MCP サーバーを通した応答の文字は `toolText.ts` の `toolText` で読む。
- MCP サーバーから起動中のアプリへの接続を確かめるときは `instanceServer.ts` の `startInstanceServer` を使う。
- 開いている文書の情報（文書の ID とパス）だけが要る MCP のテストには `documentSession.ts` の `documentSession` を使う。
- 文字の計測だけが要るときは `fakeCanvas.ts` の `textContext` を使う。
- PNG の描画命令を確かめるときは `fakeCanvas.ts` の `fakeCanvas` に、記録したい命令だけを渡す。キャンバスを何枚も使う処理は、枚数や順序を確かめる形がテストごとに違うので、各ファイルに置く。
- フレーム1つだけを PNG に描くときは `framePng.ts` の `renderSingleFramePng` を使う。親の並びやテーマを確かめるときは、文書を作って `renderFramePng` を呼ぶ。
- 埋め込みフォントのデータは `fontFile.ts` の `testFontBytes`・`testFontSource`、範囲選択の結果は `marquee.ts` の `nodesInMarquee` で用意する。
- 状態の更新や effect まで確かめるフックのテストは `renderHook.tsx` の `renderHook` で動かす（DOM は描かない）。effect を動かさず、1 回描画した結果だけを確かめるときは `renderHookOnce` を使う。編集画面の文書と操作は `editorDocument.ts` の `useEditor` を渡す。
- 開閉や入力の途中の状態を確かめるときは、`mount.ts` の `mount` で部品を描画し、`aria-label` で要素を探してイベントの処理を呼ぶ。位置・フォーカスの移動・イベントの伝わり方は再現しないので、それらはブラウザで確かめる。
- 編集画面のどこに何を置くか、領域どうしのつながりを確かめるときは、`editorPage.tsx` の `openEditorPage` で画面全体を描画する。左右のパネルやキャンバスなどの各領域は、受け取った値を記録する部品に置き換えてある。起動時の復元データは 2 つ目の引数で渡し、ショートカットは `press`、MCP の要求は `request` で送る。
- `mount` で描いた要素どうしが同じかは `assert.ok(a === b)` で確かめる。`assert.equal` は、失敗したときに要素の中身をすべて文字にして出す。

## 型検査

テストも `pnpm build` で型を検査する（`tsconfig.tests.json`）。型に合わない入力が断られることを確かめるときは、`factories.ts` の `mistyped` を通して、わざと渡していることを示す。文書として不正な要素は `document(mistyped(要素))` に入れ、ほかの必須の項目が欠けていて失敗することのないようにする。ほかの型エラーは、`any` や `@ts-expect-error` で隠さず、見本データや準備を直す。

## 画面のソースを文字列で調べない

`src/` のソースを文字列として読むテストは、動作が同じでも書き方を変えるだけで失敗する。部品を描画し、表示と操作の結果を確かめる。`src/` のパスをモジュールの読み込み以外で書くと、`pnpm lint` が止める（`scripts/no-source-text.ts`）。`App.css` を読んで色や寸法の段を確かめるテストと、`.oxlintrc.json` に挙げた、依存の向きや Rust との一致を調べるテストは例外にしている。

## 編集コマンドを増やすとき

`command-save.test.ts` は、`src/document/commands/index.ts` が公開するすべての編集コマンドを見本の文書に対して動かし、成功したら必ず保存できることを確かめる。コマンドを増やしたら `attempts` に引数を足す（足さないと失敗する）。文書に新しい種類の項目や参照を増やしたら、使う場所（要素・定義・上書き・組み合わせの差分・slot の中身）ごとに見本へ足す。

## アプリ本体との共通の値

コマンド名・イベント名・待ち時間・大きさの上限など、Rust と TypeScript の両方に書く値は `tauri-contract.test.ts` で一致を確かめる。両方に書く値を増やしたら、ここに検査を足す。登録ファイルの見本 `fixtures/instance-registration.json` は、`src-tauri/src/mcp_registry.rs` のテストも読む。
