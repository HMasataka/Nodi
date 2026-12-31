# フロントエンドの構成

エディタ画面は `src/pages/editor/` に置き、ドキュメントのモデル・操作・履歴・保存形式は `src/document/` に置く。ファイル入出力、MCP 向け API、Tauri への接続はそれぞれ別の境界に置く。

| 場所 | 責務 |
| --- | --- |
| `src/App.tsx` | エディタページの起点 |
| `src/pages/editor/index.tsx` | 3列の全高レイアウト（左パネル・キャンバス・右パネル）と、キャンバスに浮かせるチップ・作成ツール・タイムラインの接続 |
| `src/pages/<page>/components/atoms/` | 単一の入力やアイコン、リサイズハンドル |
| `src/pages/<page>/components/molecules/` | 入力を組み合わせた編集欄や描画ノード |
| `src/pages/<page>/components/organisms/` | キャンバス、レイヤー一覧、プロパティなど画面領域 |
| `src/pages/editor/documentStore.ts` | 履歴・ドラッグ中の仮の文書・選択（要素かコンポーネントの組み合わせのどちらか）・開いているファイル・エラーを 1 つに持つ、編集中の文書の状態と、それを変える操作 |
| `src/pages/editor/documentFileOperations.ts` | 文書を開く・保存する・読み直す操作。画面と MCP の両方の入口 |
| `src/pages/editor/hooks/useEditorDocument.ts` | 文書の状態を画面で読み、ファイル操作・復元・確認ダイアログ・外部の変更の監視・MCP をつなぐ |
| `src/pages/editor/hooks/useRecovery.ts`・`useConfirmation.ts`・`useExternalChanges.ts` | 復元データの読み書き、確認のダイアログ、開いているファイルの外部の変更の監視 |
| `src/pages/editor/store.ts` | 画面の状態の置き場所。変えた直後の値を、描き直しを待たずに読める |
| `src/pages/editor/creation.ts` | 要素の作成初期値 |
| `src/pages/editor/actions/` | 画面からの編集操作。要素・プロパティ・作成と取り込み・コンポーネント・パレット・変数・フォント・テーマ・余白・タイムラインごとに 1 ファイルで、`src/document/` の操作につなぐ |
| `src/pages/editor/hooks/useEditorActions.ts`・`useFrameExport.ts` | 編集操作を画面に渡す組にまとめる。選択中のフレームの PNG・SVG への書き出し |
| `src/pages/editor/components/organisms/Timeline/` | 再生操作とキーフレーム・タイムラインの編集 |
| `src/pages/editor/components/molecules/FileChip/` | キャンバス左上のファイルのチップとファイルメニュー（開く・保存・SVG 取り込み・元に戻す・やり直す） |
| `src/pages/editor/components/molecules/ActionChip/` | キャンバス右上の倍率、プレビューの切り換え、右パネルの開閉 |
| `src/pages/editor/components/organisms/PreviewStage/` | 選択中のフレームを指定した幅で描くプレビュー（幅の切り換え・入力、画面の高さの指定とその中のスクロール、画面の端に固定した要素、押した要素の行き先への画面の切り替え、コンポーネントの状態の切り替え、× と Esc で編集に戻る） |
| `src/pages/editor/components/molecules/FloatingTools/` | キャンバス下中央の作成ツール（描くツール・画像の取り込み・アイコン・メモ・タイムラインの開閉） |
| `src/pages/editor/panelLayout.ts`・`hooks/usePanelLayout.ts` | 左右のパネルとタイムラインの開閉状態と列の幅 |
| `src/pages/editor/components/organisms/AssetsPanel/` | 左パネルのアセット。コンポーネント・テーマ・色・余白・変数・フォントファイルの節を 1 ファイルずつに分け、`AssetsPanel` に節ごとの項目と操作を渡す |
| `src/pages/editor/components/organisms/Inspector/` | 右パネルのプロパティ。`Inspector` が見出しと、下位の画面か節の並びのどちらを出すかを決め、要素の種類ごとの節・共通の節・組み合わせの差分の編集を 1 ファイルずつに分ける |
| `src/pages/editor/components/molecules/CanvasNode/` | キャンバスに描く要素。`CanvasNode.tsx` が種類ごとの描き方、`NodeButton.tsx` がどの種類にも付く外枠・影・つまみ・ポインタの処理を持つ |
| `src/pages/editor/components/molecules/TextAppearance/` | テキストの本文・選択範囲の装飾・文字の見た目の編集欄 |
| `src/pages/editor/overrideLabels.ts` | 上書きできる属性の表示名。プロパティの欄と上書きの一覧で使う |
| `src/pages/editor/fontFamilyLabel.ts` | 書体の表示名 |
| `src/pages/editor/composingKey.ts` | 日本語などの変換中に押したキーかの判定 |
| `src/pages/editor/editingField.ts` | 選択を変える前に、編集中の入力欄を確定する |
| `src/pages/editor/hooks/useCanvasInteraction.ts` | キャンバスで進んでいる操作（`types.ts` の `CanvasOperation`）を 1 つだけ持ち、ポインタとキーの入力を操作ごとの処理へ振り分ける。Undo / Redo の可否もここで決める |
| `src/pages/editor/canvasOperation.ts` | 操作を始めてよい条件と、操作の途中で止めるものの判定 |
| `src/pages/editor/interactions/` | 操作ごとの処理（要素のドラッグ・パスの点・図形の描画・ペン・範囲選択） |
| `src/pages/editor/dragging.ts` | ドラッグの移動量から、要素やパスの点の新しい形とスナップのガイド、slot へ落としたあとの文書を求める計算 |
| `src/pages/editor/hooks/useCanvasViewport.ts`・`useSpacePressed.ts` | パン・ズーム、Space キー操作、MCP からの表示位置調整 |
| `src/pages/editor/hooks/useMcpBridge.ts` | 実行中のアプリへの MCP 要求を編集 API に渡す。編集画面の撮影・画像の追加・ファイル操作（保存・新規作成・開く）は、撮影や読み込みを待って非同期に応答する。開いている文書の情報は変わるたびにアプリ側へ知らせ、アプリの存在の確認（`get_instance_info`）には Rust 側が画面を待たずに答える |
| `src/pages/editor/canvasCapture.ts` | MCP の編集画面の撮影。選択枠などを隠して WebView を撮り、キャンバスの範囲を切り出して照合用の数値を付ける |
| `src/pages/editor/shortcuts.ts`・`hooks/useEditorShortcuts.ts` | キーボードショートカットの判定と実行。割り当ては `docs/shortcuts.md` |
| `src/pages/editor/hooks/usePreviewAnimations.ts` | プレビューの中の操作で始まるアニメーションの再生 |
| `src/pages/editor/hooks/usePreviewVariants.ts` | プレビューの中の操作で切り替えたコンポーネントの状態 |
| `src/pages/editor/hooks/usePreviewMode.ts` | プレビューの開閉と、対象のフレーム |
| `src/pages/editor/numberInput.ts` | 数値の欄の入力の読み取り。数値の欄は `atoms/NumberField` を使い、空欄と数でない入力は確定せず元の値に戻す |
| `src/pages/editor/hooks/useDraft.ts` | 入力欄の下書きと、欄を離れたときの確定。外からの値の変化も取り込む |
| `src/pages/editor/hooks/usePopover.ts` | ボタンから開くメニュー・アイコンの選択肢・書体の選択肢に共通の、開閉（外側を押す・Esc・フォーカスの戻し）と置き場所 |
| `src/pages/editor/hooks/useEmbeddedFonts.ts`・`useFontFileDrop.ts` | 埋め込みフォントの読み込みと、フォントファイルのドロップ |
| `src/pages/editor/hooks/useRecentIcons.ts` | 最近使ったアイコン（ブラウザに残す） |
| `src/pages/editor/hooks/useAnimationTriggers.ts` | ポインタを重ねた・押した要素から、動かすアニメーションのきっかけを求める |
| `src/pages/editor/selectionDetails.ts` | 選択中の要素について画面に出す値（間隔、文字とアイコンのずれ、インスタンスの参照元、上書きを重ねた要素） |
| `src/pages/editor/hooks/usePlayback.ts` | アニメーション再生ヘッドの再生・停止・シーク |
| `src/pages/editor/canvasStyles.ts`・`colorContext.ts` | キャンバスに描く要素の CSS と、文書の色参照を画面の部品で解決するための React コンテキスト |
| `src/pages/editor/snapping.ts` | 移動・リサイズ中の吸着とガイドの計算 |
| `src/pages/editor/geometry.ts`・`viewport.ts`・`camera.ts` | 仮想カメラ、画面座標・ズームからドキュメント座標への変換 |
| `src/document/types.ts` | ドキュメントの型・既定値と、型・保存形式・MCP が共有する選択肢の一覧 |
| `src/document/layoutCheck.ts` | 文字の切れ・はみ出し・文字同士の重なりの検査（MCP の `check_layout`） |
| `src/document/geometry.ts` | 親フレームのアフィン変換を含む絶対座標・AABB走査と、マスク／クリップを加味した表示領域AABBの問い合わせ |
| `src/document/documentNodes.ts` | 文書のすべての要素（slot の中身とコンポーネントの定義の中を含む）をたどる・変える関数 |
| `src/document/commands/` | 作成・更新・スタイル・構造変更。`index.ts` が公開操作の入口 |
| `src/document/pinned.ts` | プレビューの画面を、流れるものと画面の端に固定するものに分ける処理 |
| `src/document/history.ts`・`measure.ts` | 編集履歴と履歴時点の数値計測 |
| `src/document/layout.ts` | 自動レイアウトの座標解決（編集画面と PNG 書き出しが共用する純粋関数） |
| `src/document/instances.ts`・`overrides.ts` | インスタンスを定義・組み合わせ・上書き・slot から通常の要素に解決する処理と、上書きの重ね合わせ・差分、すべての上書きと組み合わせの差分をたどる・変える関数 |
| `src/document/colorRef.ts`・`variables.ts` | パレットの色と変数の参照をテーマに合わせて値に解決する純粋関数 |
| `src/document/iconLibrary.ts`・`icons/` | アイコン集のデータと検索・描く形の取得。データは `scripts/build-lucide-icons.ts` で作る |
| `src/document/animation.ts` | キーフレーム・遅延・緩急・繰り返しから時刻 `t` の属性値を計算する純粋関数 |
| `src/persistence/` | 保存形式の検証・JSON 変換、ファイル選択・読み書き、復元データの検証 |
| `src/document/commands/combine.ts` | 図形の合体・型抜き・交差（交点の計算は path-bool を使う） |
| `src/document/fontSubset.ts`・`fontCharacters.ts`・`joyoKanji.ts` | 埋め込んだフォントの文字の絞り込み（harfbuzz の WebAssembly を使う）と、字形のある文字の読み取り |
| `src/rendering/` | 編集画面と PNG 書き出しが使う描画処理（文字の折り返しと計測・埋め込みフォントの読み込み・影の画素計算・描画色） |
| `src/agent/` | ドキュメント操作を MCP 用の参照・要求・応答へ変換 |
| `src/export/` | フレームの PNG・SVG への描画と保存処理。`exportedFrame.ts` が書き出すフレームを解決する。PNG は `framePng.ts` が入口で `paintNode.ts` が、SVG は `frameSvg.ts` が入口で `nodeSvg.ts` が、要素ごとの重ね方と種類ごとの描き方を決める。SVG の文字は、`svgText.ts` が PNG の `paintText.ts` の命令を記録して作る |
| `src/ipc/` | Tauri のダイアログ・コマンド・イベントとブラウザの画像読み込みを扱う境界。MCP の要求の受け取りと応答だけは `useMcpBridge.ts` が直接 Tauri につなぐ |

依存方向は `atoms ← molecules ← organisms ← page`。下位のコンポーネントから上位のコンポーネントを import しない。各コンポーネントは専用フォルダに実装と re-export 専用の `index.ts` を置き、層全体のバレルは作らない。ページ固有の部品はまずそのページの `components/` に置く。

`src/pages/editor/index.tsx` では、文書に属さない画面の状態（パネルの開閉、選んだツールなど）を `EditorPage` に、文書に属する画面の状態（プレビュー中か、開いている上書き、選んだパスの点など）を `DocumentEditor` より下に置く。`DocumentEditor` は文書を切り替えるたびに作り直すので、前の文書の状態は残らない。

画面からドキュメントを変更するときは `src/document/` の操作結果を `documentStore.ts` の `applyDocument`・`applyEdit` に渡す。MCP からの変更も同じ履歴を通る。描画には `useEditorDocument` の `state` を使い、イベントの処理や待ち時間のあとで今の値が要るときは `editor`（`editor.design()` など）から読む。`state` は次に描き直すまで変わらない。要素の種類を足すと、編集画面の `CanvasNode` と PNG の `src/export/paintNode.ts` の種類ごとの分岐が型エラーになるので、両方に描き方を書く。レイヤーの表示が増えたときは `LayersPanel`、編集項目が増えたときは対応する編集欄と `Inspector` を更新する。`Canvas` は表示、`useCanvasInteraction` はその操作を担当する。キャンバスの操作を増やすときは、`CanvasOperation` に種類を足し、始めてよい条件を `canvasOperation.ts` に書く。

画面に出す座標や大きさは、`src/rendering/resolveForScreen.ts` で解決した文書から求める。画面側から `resolveDocumentInstances`・`resolveDocumentLayout` を直接呼ばず、`pnpm lint` でも `src/pages/` からの import を止める。キャンバスで押した位置と要素を突き合わせるとき（範囲選択、描き始め）は、さらに再生中のアニメーションを当てた、見えているとおりの文書を使う。どちらの座標も保存する値とは別のものなので、保存するときは元の文書の値を変える。

依存方向はドキュメントの型・編集操作・履歴 → ファイル/MCP/画面側のアダプター。文書全体の要素を数える・変えるときは `documentNodes.ts` の `documentNodes`・`mapDocumentNodes` と、`overrides.ts` の `documentOverrides`・`mapDocumentOverrides` を組で使う。自分で `document.children` と `document.components` をたどると、slot の中身や組み合わせの差分を見落としやすい。`src/document/` から React、Tauri、ファイル選択や MCP の都合を参照しない。編集コマンド内では `tree.ts`・`validation.ts` と、ID・連番・複製の名前を作る `naming.ts` を共有する。ほかの操作ファイルを使うのは、既存の操作を組み合わせる場合（`svgImport.ts` は `create.ts` と `style.ts`）と、同じ規則を使う場合（`variant.ts` は上書きの規則を持つ `instance.ts`）に限り、互いに参照し合わない。

MCP の公開ツールとアプリ側の要求検証は `src/agent/contracts.ts` の入力スキーマを共有する。`scripts/mcp-server.ts` はツール説明と接続、`src/agent/sessionBridge.ts` は対象の文書の確認と非同期の操作、`src/agent/bridge.ts` は残りの操作の入力の検証と振り分けを担う。操作を足すときは、`contracts.ts` に入力スキーマを足すと、処理と説明を書いていない場所が型エラーになる。非同期に応答する操作は `ASYNC_METHODS` にも足す。ドキュメント編集の制約はコマンド側で維持する。

文書の値の選択肢（並べ方・画像のフィット・文字揃えなど）は `src/document/types.ts` の定数に書き、型、`src/persistence/format.ts`、`src/agent/contracts.ts` はその定数から作る。`contracts.ts` と `types.ts` は `scripts/mcp-server.ts` が Node で直接読むので、値の import に `@/` を使えない。`contracts.ts` だけは相対パスで import し、lint でもこのファイルの `@/` を禁止している。

## 色

- 編集画面の UI 色は `src/App.css` の `:root` に定義した CSS カスタムプロパティを使う。ルール内に色のリテラルを書かない。
- `:root` の色は2層に分ける。
  - パレットの段：`--white`、`--grey-900`〜`--grey-050`、`--purple-900`〜`--purple-050`、`--red-900`〜`--red-050`。色のリテラルはここにだけ書く。配色は `designs/README.md` の「配色」に合わせ、灰色は Swatches の Grey、主役は Palette 18 の紫、エラーは Palette 18 の補助色 Red (Vivid) を使う。
  - 用途名：`--ink`、`--line`、`--accent` など。段を `var()` で参照し、半透明は `color-mix()` で作る。ルールは用途名だけを参照し、段を直接参照しない。
- 紫は選択と主な操作に限って使い、それ以外の面・線・文字は灰色の段から選ぶ。
- キャンバスと PNG の両方で使う描画色は `src/rendering/colors.ts` に置く。テキストのインラインコード背景など、2つの描画経路で一致させる必要がある色が対象。
- 文書の既定色（`src/document/types.ts` の `DEFAULT_RECTANGLE_STYLE` など）は保存データの意味を持つため、UI トークンとは分けて扱う。

## 寸法

- 余白・角丸・文字サイズ・行高は `src/App.css` の `:root` にある段を使う。値は `designs/README.md` の「共通の約束」に合わせている。
  - 余白：`--space-0`・`4`・`8`・`12`・`16`・`20`・`24`・`32`
  - 角丸：`--radius-4`・`6`・`8`・`12`
  - 文字サイズ：`--font-size-11`・`12`・`13`・`15`
  - 行高：`--line-height-11`・`12`・`13`・`15`。対応する文字サイズと組にして使う。
- 新しく書くルールでは、`padding`・`margin`・`gap`・`border-radius`・`font-size`・`line-height` に数値を直接書かず、段を参照する。段にない値が必要になったら、先にデザインを見直す。
- 行や見出しの中の 24px のアイコンボタンは `IconButton` の `size="small"` を使い、置き場所ごとに大きさを書かない。プロパティに 28px 高の行を足すときは、`App.css` の共通のルールにクラスを加え、違いだけを個別に書く。
- 既存のルールは、デザインに合わせて書き換えるときに段へ置き換える。

