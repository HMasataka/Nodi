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
