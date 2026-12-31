# MCP から Nodi を操作する

Nodi デスクトップアプリを起動すると、外部 MCP クライアントから接続できる。MCP サーバーは stdio で動作し、選択したローカルの Nodi アプリのメモリ上の文書を操作する。複数アプリの同時起動に対応し、無題の文書も対象にできる。`pnpm dev` のブラウザ表示だけでは接続できない。

## 接続

1. Node.js 22.18 以降を用意し、Nodi を起動する。
2. MCP クライアントのサーバー設定で、`node` とアプリに同梱した `nodi-mcp.mjs` の絶対パスを指定する。
3. クライアントを再起動し、`nodi` サーバーのツールが表示されることを確認する。
4. `list_instances` を呼び、起動中のアプリと文書を確認する。
5. 一覧の `instanceId` と `documentSessionId` を `select_instance` へ渡して対象を選ぶ。アプリが1つでも選択は必須。

`nodi-mcp.mjs` は、MCP サーバーを依存パッケージごと 1 ファイルにまとめたもの。置き場所はアプリと同じフォルダで、Windows では `nodi.exe` の隣（`x64-setup.exe` で入れた場合の既定は `%LOCALAPPDATA%\Nodi`）、macOS では `Nodi.app/Contents/Resources`。

設定例（macOS で `/Applications` に入れた場合）:

```json
{
  "mcpServers": {
    "nodi": {
      "command": "node",
      "args": ["/Applications/Nodi.app/Contents/Resources/nodi-mcp.mjs"]
    }
  }
}
```

### WSL から Windows 版につなぐ

Nodi は Windows 側の `127.0.0.1` でだけ待ち受けるので、WSL の Node で動かした MCP サーバーからは届かない（WSL のネットワークが NAT モードの場合）。WSL の MCP クライアントには、Windows の `node.exe` で同梱のファイルを動かすよう登録する。接続情報は Windows 側の既定の場所から読むので、`NODI_INSTANCES_DIR` は要らない。

```sh
claude mcp add nodi -- node.exe 'C:\Users\<ユーザー名>\AppData\Local\Nodi\nodi-mcp.mjs'
```

### リポジトリから動かす

開発中は、`pnpm install` したリポジトリの `scripts/mcp-server.ts` を `node` で直接動かせる。`pnpm tauri dev` で起動した Nodi にもつながる。

```json
{
  "mcpServers": {
    "nodi": {
      "command": "node",
      "args": ["/path/to/Nodi/scripts/mcp-server.ts"]
    }
  }
}
```

同梱する `nodi-mcp.mjs` は `pnpm build:mcp`（[vite.mcp.config.ts](../vite.mcp.config.ts)）で `dist-mcp/` に作る。`pnpm build:app` は [src-tauri/tauri.release.conf.json](../src-tauri/tauri.release.conf.json) を重ねてこれを作り、アプリに入れる。引数なしの `pnpm tauri build` では同梱されない。

各アプリはユーザーの設定ディレクトリの `com.hmasataka.nodi/instances/<instanceId>.json` に、自分の接続情報（ID・PID・ポート・トークン）を登録する。macOSの既定の親ディレクトリは `~/Library/Application Support`。MCPサーバーが読む登録ディレクトリは環境変数 `NODI_INSTANCES_DIR` で指定できる。登録ファイルには接続トークンが入るため、リポジトリへ追加しない。

## 対象アプリと文書の選択

`list_instances` は各登録先へ問い合わせ、`instances` に `instanceId`、`pid`、`documentSessionId`、`filePath`、`documentName`、`ready` を返す。未保存の文書は `filePath: null`。復元確認中のアプリも表示するが `ready: false` の間は選択できない。ポートとトークンは返さない。画面が時間のかかる処理をしている間も、アプリは一覧に出る。応答がない、または登録が不正な項目は一覧から除き、件数を `unavailable` で返す。登録ディレクトリ自体を読めない場合はエラーになる。

```text
list_instances {}
select_instance {"instanceId":"一覧で得たアプリID","documentSessionId":"一覧で得た文書セッションID"}
get_state {}
```

- 選択先はMCPサーバープロセスごとに独立して保持する。別アプリの起動、ウィンドウの前面化、一覧の再取得では変わらない。
- 接続情報は選択時に固定する。各要求はその時点の選択先へ送信し、別アプリへの自動切り替えや失敗した編集の自動再送はしない。
- 文書を開く／復元すると、新しい `documentSessionId` を発行する。同じファイルを開き直した場合も変わる。通常の編集・保存・Undo/Redoでは変わらない。
- 取得・選択・編集ツールのすべてで文書セッションをアプリ側の実行直前に照合する。不一致なら文書を変更せず、MCP側の選択を解除する。再び一覧を取得し、選び直す。自分が `new_document`・`open_document` で切り替えた場合だけは、選択先も新しい文書に移るので、選び直さずに続けられる。
- 対象終了や通信タイムアウトでも選択を解除する。タイムアウトは「編集されなかった」保証ではないため、再選択後に状態を確認する。`select_instance` 自体が失敗した場合も以前の選択は維持しない。
- 要求が大きすぎる（本文が 20,000,000 バイトを超える）など、要求の内容が原因の失敗では選択を解除しない。理由がエラーで返り、選び直さずに続けて操作できる。
- アプリが正常終了すると自分の登録だけを削除する。異常終了で残った登録は接続確認で一覧から除外するが、MCP側ではファイルを削除しない。再起動は別IDとなり再選択が必要。
- これはMCPの接続対象を分離する仕組みであり、文書の共同編集・同期を提供するものではない。文書の保存・新規作成・切り替えは「[文書の保存](#文書の保存)」と「[文書の新規作成と切り替え](#文書の新規作成と切り替え)」のツールで行う。

## ツールと確認手順

- `list_instances`: 起動中のNodiと現在の文書を一覧取得する。
- `select_instance`: アプリIDと文書セッションIDで操作対象を固定する。文書や履歴は変更しない。
- `get_state`: 開いているドキュメント・選択要素・要素一覧。
- `get_element`: ID で要素を参照。
- `select_element`: `id` で要素を選択し、全体が見えるように画面をパン・ズーム。名前・親階層、ドキュメント絶対位置、表示後の画面座標と倍率を返す。選択と表示だけなので未保存状態や履歴は変わらない。
- `export_frame_png`: `frameId` のフレームを PNG 書き出しと同じ処理で描き、MCP の画像として返す。詳しくは「[フレームの PNG 書き出し](#フレームの-png-書き出し)」。
- `capture_canvas`: 編集画面に今表示しているキャンバス、または `frameId` で指定したフレームを撮り、MCP の画像（PNG）と照合用の数値を返す。詳しくは「[編集画面の撮影](#編集画面の撮影)」。
- `save_document`: 文書をファイルに保存する。詳しくは「[文書の保存](#文書の保存)」。
- `new_document`・`open_document`: 空の文書を作る、既存の文書を開く。詳しくは「[文書の新規作成と切り替え](#文書の新規作成と切り替え)」。
- `list_revisions`: 作成順のリビジョン ID・親 ID・現在/保存済み状態。Undo 後に分岐した旧時点も含む。
- `get_revision_element`: `revisionId` と `elementId` で、指定時点の要素の親基準座標とドキュメント基準の四辺・中心を取得。
- `compare_revisions`: `fromRevisionId`、`toRevisionId`、`elementId` で、同じ要素の2時点の座標・寸法差分を取得。
- `measure_elements`: `revisionId`、`firstId`、`secondId` で、2要素の方向、中心差、軸ごとの間隔と重なりを取得。
- `check_layout`: `frameId` のフレームの中を調べ、見つけた問題を一覧する。文書と履歴は変わらない。
  - `clippedTexts`: 文字が自分の枠に収まらず、切れて描かれるテキスト。`hiddenWidth`・`hiddenHeight` は切れた量。
  - `overflows`: 親のフレームからはみ出した要素。`overflow` に `top`・`right`・`bottom`・`left` ごとのはみ出した量が入る。テキストは枠ではなく、文字のある範囲で調べる。
  - `overlappingTexts`: 文字のある範囲が重なったテキストの組。`width`・`height` は重なった大きさ。回転したテキストは、回転後の文字を囲む四角で調べる。
  - 隠した要素は調べない。意図したはみ出しや重なりは、その要素の ID を `ignoreIds` に渡して外す。例えばダイアログのフレームを渡すと、ダイアログの文字と背景の画面の文字との重なりは出ず、ダイアログの中の問題は出る。
  - インスタンスの中の要素の `id` は、`インスタンスの ID/子の ID` になる。`/` より後ろは `set_instance_override` の `childId` に使える。
- `add_element`: `type`（`frame`・`rectangle`・`ellipse`・`text`）、`name`、`x`、`y`、`width`、`height`（必要なら `parentId`）を指定して追加。テキストの場合は `content` も必須。
- `rename_element`: ID と新しい名前で改名。
- `move_element`: ID と親基準の X・Y で移動。
- `reparent_element`: `id` の要素を `parentId`（フレームの ID、`null` で最上位）へ移し、兄弟の中の位置 `index`（0 が最背面、省略時は最前面）を決める。同じ親を指定すると重なり順だけが変わる。
  - `keep: "visual"`（既定）は見た目の位置と回転を保つ。自動レイアウトや内容に合わせたあとの位置・大きさ・回転を、新しい親の座標に直して格納する（回転した親の中へ移しても四隅は動かない）。`keep: "local"` は親基準の `x`・`y`・回転をそのまま使う。
  - 自分自身や子孫の中、フレームでない要素の中、インスタンスの中へは移せない。slot の中身から外へは出せるが、slot の中へ入れるときは `fill_slot` を使う。
- `reorder_element`: `id` の要素の重なり順を、同じ親の中で `direction`（`front`・`back`・`forward`・`backward`）に変える。
- `set_text_content`: ID と本文でテキストを変更。
- `set_element_geometry`: ID と親基準の `x`・`y`・`width`・`height`（px）で位置と寸法を変更。サイズモードが `hug` の向きの大きさを変えると、その向きは `fixed` になる（変えたかどうかは解決後の大きさと比べる）。
- `set_skew`: `id` と `skewX`・`skewY`（度、-90 より大きく 90 より小さい値、少なくとも一方）で、要素を中心を軸に横・縦へ傾ける。0 で外し、指定しなかった向きは変えない。反転のあと、回転の前に掛かり、位置と大きさは変わらない。メモは傾けられない。要素の情報には傾けているときだけ `skewX`・`skewY` が入る。
- `set_flip`: `id` と `flipX`・`flipY`（真偽値、少なくとも一方）で、要素を中心を軸に左右・上下へ裏返す。`true` で裏返し、`false` で元の向きに戻し、指定しなかった向きは変えない。反転は回転より先に掛かり、位置と大きさは変わらない。メモは反転できない。要素の情報には裏返しているときだけ `flipX: true`・`flipY: true` が入る。
- `set_layout_positioning`: `id` と `positioning`（`auto`・`absolute`）で、自動レイアウトのフレームの子を並びから外して親基準の `x`・`y` に置くか切り替える。`absolute` にするときは、並びで決まっていた位置と大きさに置く。要素の情報には `layoutPositioning: "absolute"` が入る。
- `set_pinned_edge`: `id` と `edge`（`top`・`bottom`、`null` で外す）で、最上位のフレームの直接の子を、プレビューでスクロールしても画面の同じ位置に残す。ほかの場所の要素に指定するとエラーになる。要素の情報には `pinnedEdge` が入る。
- `set_size_constraint`: `id`・`axis`（`width`・`height`）と、`mode`（`fixed`・`fill`・`hug`）・`min`・`max`（`null` で外す）でサイズモードを変更。テキストの自動幅は幅も高さも `hug`、幅固定・高さ自動は高さだけ `hug`。自動レイアウトのフレームを `hug` にすると、子・余白・間隔から大きさが決まる。`hug`・`fill` から `fixed` にすると、解決後の大きさを格納する。
- `set_frame_layout`: `id` と、`layoutMode`（`none`・`vertical`・`horizontal`・`grid`）・`padding`・`gap`・`alignItems`（横並びでは文字のベースラインでそろえる `baseline` も選べる）・`justifyContent`・`layoutWrap`（横並びの子を次の行へ折り返す）・`rowGap`（折り返した行とグリッドの行の間隔、`null` で `gap` と同じに戻す）・`gridColumns`（グリッドの列。`{ mode: "fixed", size }`・`{ mode: "fill", size? }`・`{ mode: "hug" }` の配列、`null` で同じ幅の2列に戻す）・`gridRowHeight`（行の高さ、`null` で内容に合わせる）・`paddingRef`・`gapRef`（共通余白の ID、`null` で外して今の値を残す）でフレームの自動レイアウトを変更。`padding` は全辺共通の数値か `{ top, right, bottom, left }` の4辺で、直接指定すると共通余白の参照を外す。要素の情報の `padding` は、4辺が同じなら数値、違えば4辺で返す（共通余白を参照しているときはその値）。
- 要素の情報には、既定（`fixed`）以外の `widthConstraint`・`heightConstraint` と、自動レイアウトや内容に合わせたあとの位置と大きさ `resolved`（格納値と違うときだけ）が入る。
- `set_shape_style`: 矩形・楕円の `fill`（`#RRGGBB` または `null`）・`stroke`（`{ color, width, dash? }` または `null`）、矩形の `cornerRadii`（`topLeft`・`topRight`・`bottomRight`・`bottomLeft`）を変更。線は全辺で同じ太さで、`align`（`inside`・`center`・`outside`）で位置を選ぶ。省略時はパスなら中央、それ以外は内側。`color` には、`fill` と同じ形の線形・放射状グラデーションも指定できる（`set_border` の辺線は単色だけ）。`dash` は線と隙間の長さ（px）を交互に並べた 1〜8 個の配列で、省略すると実線（[文書形式](document-format.md)の `stroke`）。
- `set_mask`: 矩形・楕円・パス・テキストの `isMask` を真偽値で切り替える。マスクは後続の同じ親の兄弟を、次のマスクまでクリップする。未選択時のマスクはレイヤー一覧から選択する。
- `set_visible`: 要素の表示 `visible` を真偽値で切り替える。隠した要素は編集画面・PNG 書き出しに描かず、範囲選択・スナップ・自動レイアウトの計算からも外す。レイヤー一覧と `get_state` の要素一覧には残る。隠したマスクは兄弟を切り抜かない。
- `set_interactions`: `id` と、変えるきっかけ `hover`・`click`（`null` で外す）で、プレビューで操作したときに起きることを付ける。形は[文書形式](document-format.md)の `interactions` と同じ。例：`{ "id": "nd_button", "click": { "type": "navigate", "frameId": "nd_home" } }`。文書にない行き先や組み合わせを指すとエラーになる。要素の情報には、要素自身に付けた指定があるときだけ `interactions` が入る。インスタンスの中の要素は `set_instance_override` の `override` の `interactions` で上書きし、`{ "interactions": { "click": null } }` で定義の指定を外す。
- `set_annotation`: `id` と `annotation`（空でない文字列、`null` で外す）で、要素に注記（デザインの意図や実装の注意）を付け替える。注記は見た目に影響せず、編集画面・プレビュー・PNG 書き出しには出さない。メモには付けられない。要素の情報には、要素自身に付けた注記があるときだけ `annotation` が入る。インスタンスの中の要素の注記は `set_instance_override` の `override` の `annotation` で上書きし、`null` で定義の注記を外す。
- `set_opacity`: 要素全体の不透明度 `opacity` を0〜1で設定する。フレームは子を含むグループに適用する。
- `set_shadows`: 要素の影を `shadows`（配列）でまとめて置き換える。空の配列で影をなくす。各影は `kind`（`outer`・`inner`、省略時 `outer`）・`color`・`offsetX`・`offsetY`・`blur`（0 以上）・`spread`（省略時 0、負で縮める）。前の影ほど上に描く。色は6桁／8桁HEXかパレット参照。
- `set_blend_mode`: `id` と `mode`（`normal`・`multiply`・`screen`・`overlay`・`darken`・`lighten`）で、下の色との混ぜ方を変える。`normal` で混ぜずに重ねる。要素の情報には、`normal` 以外のときだけ `blendMode` が入る。
- `set_grain`: 紙の粒やかすれのような、明暗の細かい粒を要素全体に重ねる。`grain` は `size`（粒の大きさ px、0.5〜64）と `amount`（濃さ、0より大きく1以下）で、`null` で外す。
- `set_backdrop_blur`: フレーム・矩形・楕円・パスの後ろに描いたものを、塗りの形の中だけぼかす。`blur` は標準偏差の px 値で、0で解除する。OS の撮影機能が背景ぼかしを写さないため `capture_canvas` の画像ではぼけない。見た目は `export_frame_png` で確かめる。
- `set_blur`: 要素全体のぼかしの標準偏差 `blur` を0以上のpx値で指定する。0で解除する。画像の色調整フィルターとは別。
- `set_shape_style`・`set_frame_style` の `fill` は単色や `null` のほか、`type: "linear"`、正規化した `start`・`end`、2個以上の `{ position, color }` の `stops` を持つ線形グラデーションを指定できる。
- `add_element` は `type: "icon"` と `icon`（アイコン集の中の名前）、省略可能な `library`（既定 `"lucide"`）・`color`・`strokeWidth` に対応する。アイコン集にない名前はエラーになる。
- `search_icons`: `query` の語（空白・ハイフン区切り）をすべて名前に含むアイコンを、名前の先頭で一致するものから順に返す。省略可能な `library`・`limit`（既定 50、最大 200）。結果は `{ library, version, icons }`。
- `add_element` は `type: "note"`（キャンバスに置くメモ）と `content`、`x`・`y`、省略可能な `width`（既定 240）・`height`・`exportable` に対応する。メモは最上位にだけ置けるので `parentId` は受け取らず、`reparent_element` でフレームの中へも移せない。高さは本文に合わせる。要素の情報には `content` と `exportable` が入る。
- `set_note`: メモの `content` と `exportable`（`true` で重なるフレームの PNG 書き出しにも描く）を変更する。
- `set_icon`: アイコンの `icon`（同じアイコン集の中の名前）・`color`・`strokeWidth` を変更する。アイコン集にない名前はエラーになる。
- `add_element` は `type: "path"` と `commands`、省略可能な `fillRule` に対応する。`set_path` でパスの命令列と塗り規則を更新でき、`set_shape_style` でパスの塗りと線も編集できる。パスの `stroke` には端 `cap`（`butt`・`round`・`square`、既定 `butt`）と角 `join`（`miter`・`round`・`bevel`、既定 `miter`）を指定できる。`stroke` は丸ごと置き換えるので、残したい端と角も一緒に渡す。パス以外の線に `cap`・`join` を渡すとエラーになる。要素の情報では既定でない端と角だけを返す。パスの点は要素の幅・高さに対するローカル座標で、曲線は `cubic` 命令を使う。
- `fill` に `type: "radial"`、正規化した `center`、短辺に対する0より大きく1以下の `radius`、線形と同じ `stops` を持つ放射状グラデーションも指定できる。
- `fill` に `type: "conic"`、正規化した `center`、色の始まる向き `angle`（上を0度とする時計回りの度）、線形と同じ `stops` を持つ円錐グラデーションも指定できる。テキストの色には使えない。
- `fill` に `type: "pattern"`、`pattern`（`lines`・`grid`・`dots`）、`spacing`（1以上のpx）、`size`（線の太さか点の直径のpx）、`angle`（度、`0` で横線）、`color`、`background`（`null` で透ける）を持つ模様も指定できる。すべて必須。
- `fill` に塗りの配列を渡すと、前のものほど上に重ねて描く（例：`["#00000033", { "type": "linear", … }]`）。塗りごとの不透明度は、色のアルファで指定する。配列は丸ごと置き換え、1つだけなら配列でない形で返す。
- `set_frame_style`: フレームの `fill`・`stroke`・`cornerRadii` と `clipContent` を変更。スタイルの形式は矩形と共通。
- `add_image`: `path` に PNG・JPEG・WEBP・SVG のファイル（5 MB まで）を指定し、文書に埋め込んだ画像要素を追加する。`x`・`y` は必須で、`name`・`parentId`・`width`・`height` は省略できる。`width`・`height` を両方省くと元の画像の大きさ、片方だけ省くと元の縦横比を保った大きさになる。ファイルは `add_font` と同じく MCP サーバーが読み、形式は拡張子ではなく中身で見分ける。対応しない形式・大きすぎるファイル・表示できない画像はエラーになり、文書は変わらない。結果は要素の情報と、元の大きさ `naturalWidth`・`naturalHeight`。
- `set_image_filters`: 画像の `filters` に明るさ・コントラスト・彩度・グレースケール・セピア・色相の変更項目を指定。未指定の項目は維持される。
- `set_text_style`: テキストの `fontSize`・`color`（単色か、図形の `fill` と同じ形の線形・放射状グラデーション）・`stroke`（縁取り。`color` と `width`。`null` で外す）・`textAlign`（`left`・`center`・`right`・`justify`＝折り返した行の両端をそろえる・`justify-all`＝最後の行もそろえる）・`fontFamily`（`default`・`system`・`serif`・`monospace`）・`fontWeight`（100〜900 の 100 刻み）・`lineHeight`（倍率）・`letterSpacing`（px、負値も可）・`writingMode`（`horizontal`・`vertical`）・`verticalAlign`（`top`・`middle`・`bottom`。枠の中での行の位置）・`maxLines`（描く行数の上限。超えたら末尾に「…」を付ける。`null` で外す）・`fontFeatures`（`tnum`＝等幅数字、`palt`＝文字詰めの並び。渡した並びに置き換え、`null` で外す）を変更。縦書きでは `textAlign` の `left`・`center`・`right` が上・中央・下に、`verticalAlign` が右・中央・左になる。
- `set_text_marks`: テキスト本文の UTF-16 範囲 `start`・`end` と、その範囲の `color`・`fontWeight`・`fontSize`・`fontFamily`・`underline: true`（下線）・`strikethrough: true`（取り消し線）・`ruby`（範囲に振るルビの文字列）・`code: true` を配列で指定して置換。範囲は昇順・非重複で文字境界に揃える。
- `combine_shapes`: 同じ親の矩形・楕円・パスを `ids` に2つ以上渡し、`operation`（`union`＝合体、`subtract`＝型抜き、`intersect`＝交差）で1つのパスに置き換える。型抜きは、一番下の図形から上の図形を抜く。塗り・線・効果・重なり順は一番下の図形を引き継ぎ、元の図形は残らない。自動レイアウトの中の図形とマスクは合成できない。応答は新しいパスの情報。
- `delete_element` / `duplicate_element`: ID で削除・複製。フレームの子孫も対象に含み、複製した全要素の ID を再生成。
- `list_palette`: 文書のカラーパレット一覧（`id`・`name`・6/8桁HEX の `color`）を取得。
- `add_palette_color`: `name` と6/8桁HEXの `color` でパレット色を追加。同名の色も許可する。
- `rename_palette_color`: ID と新しい `name` で改名。参照は ID なので、名前を変えても壊れない。
- `set_palette_color`: ID と6/8桁HEXの `color` で色を変更し、参照する要素へ一括反映。
- `remove_palette_color`: ID で削除。使用中の色は `deleted: true` を付けて残し、参照している要素の表示を保つ。`list_palette` にも `deleted: true` 付きで返る。削除済みの色は変更できず、新しく参照するとエラーになる。どこからも使われなくなると文書から消える。
- `duplicate_palette_color`: ID で複製し、新しい ID を割り当てる（名前は「◯ のコピー」）。テーマごとの値も写す。
- `list_fonts`: 組み込みの書体 `builtin` と、埋め込んだフォント `fonts`（`id`・`family`・`style`・`weight`・`bytes`）を返す。フォントのデータは返さない。
- `add_font`: `path` に ttf・otf のフォントファイルを指定して文書に埋め込む。ファイルは MCP サーバーが読み、アプリへ data URI で渡す。ファミリ名・太さ（可変フォントは範囲）・斜体はファイルから読む。Google Fonts の「Download family」の zip にある ttf（可変フォントか `static/` の太さごとのファイル）を渡せる。woff・woff2・ttc と、同じファミリ・斜体・太さの重複はエラー。ただし、今のフォントにない文字が増えるファイルなら、絞ったフォントを元に戻す操作として置き換える。
- `subset_font`: 埋め込んだフォント `id` の文字を、文書で使っている文字と、かな・英数字・記号・常用漢字に絞って容量を減らす。フォントの ID は新しくなり、結果の `id` に入る（元の ID と大きさは `previousId`・`previousBytes`）。フォントが絞り込みを禁じているとき、絞ると見た目が変わる古い形式のとき、小さくならないときはエラーになる。絞った後に範囲外の文字を使うと既定の書体で描かれ、テキストの情報の `missingCharacters` にその文字が入る。
- `remove_font`: 埋め込んだフォントを `id` で外す。そのファミリの最後のファイルで、使っているテキスト・フォントの変数・文字スタイルがあればエラーになる。
- テキストの `fontFamily`（`set_text_style`、`set_instance_override` の `style.fontFamily`）には、組み込みの書体名か埋め込んだフォントのファミリ名を指定する。`get_state` の `document` からはフォントのデータを外し、代わりに `fonts`（`list_fonts` と同じ形）を返す。
- `list_variables`: 数値とフォントの変数の一覧 `{ variables }` を取得する。
- `add_variable`: `type: "number"` と省略可能な `name`・`value`（既定 0）、または `type: "font"` と省略可能な `name`・`family`（既定 `default`）・`weight`（既定 400）で変数を追加する。名前を省くと「数値 1」「フォント 1」のように付ける。
- `update_variable`: `id` と `name`・`value`・`themes`（数値の最初以外のテーマの値。`null` で外す）・`family`・`weight` を変更する。どれかが不正なら何も変えない。
- `remove_variable`: 変数を削除する。使用中の変数は、パレット色と同じく `deleted: true` を付けて残し、`list_variables` にも返る。変更と新しい参照はエラーになる。
- `list_pages`: ページの一覧 `pages`（`id`・`name`、並び順）と、画面に表示しているページ `shownPage` を取得する。ページを分けていない文書も、1ページとして返す。
- `add_page`: 省略可能な `name` でページを末尾に追加する。`rename_page` は `id` の名前を変え、`move_page` は `index` 番目（0 が先頭）へ並べ替える。
- `remove_page`: ページを、置いている要素ごと削除する。最後の1ページは削除できない。
- `add_element`・`add_instance`・`add_image` は、最上位に置くときに `page` でページを指定できる。省くと表示中のページに置く。`reparent_element` は `parentId: null` と `page` で要素を別のページへ移す。要素の ID は全ページで重ならないので、ほかの操作はページを指定せずに使える。ページを分けた文書では、要素の情報に `page` が入る。
- `list_text_styles`: 文字スタイルの一覧 `{ textStyles }` を取得する。
- `add_text_style`: 省略可能な `name`・`fontFamily`・`fontWeight`・`fontSize`・`lineHeight`・`letterSpacing`・`variableRefs`（`fontSize`・`font` に変数の ID）で文字スタイルを追加する。省いた値は新しいテキストと同じ値、名前は「文字スタイル 1」のように付ける。
- `update_text_style`: `id` の名前・値・`variableRefs`（`null` で外す）を変える。使っているテキストも変わる。値を直接変えた項目は、変数の参照が外れる。
- `remove_text_style`: 文字スタイルを削除し、使っていたテキストに同じ値と変数の参照を写す。
- `apply_text_style`: `id`（テキスト）に `textStyleId` の文字スタイルを当てる。直接変えた項目も文字スタイルの値に戻る。`textStyleId: null` でつながりを外し、今の見た目を残す。要素の情報には `textStyle`（`id` と、直接変えた項目の `changed`）が入る。
- `bind_variable`: `id`（要素）・`target`（`cornerRadius`・`strokeWidth`・`fontSize`・`font`）・`variableId` で要素の属性から変数を参照する。`variableId: null` で参照を外し、今の値を残す。要素の情報には `variableRefs` が入る。
- `list_themes`: テーマ名の一覧 `{ themes }` を取得する。最初のテーマが既定。
- `set_themes`: `themes`（テーマ名の配列）で一覧を置き換える。パレット色の `color` は最初のテーマの値になる。外したテーマと新しい最初のテーマの、パレット色の値は消える。フレームが使っているテーマは外せない。空の配列でテーマをなくす。
- `rename_theme`: `from`・`to` でテーマの名前を変え、パレット色の値とフレームの `theme` も付け替える。
- `set_palette_theme_color`: `id`・`theme`・`color`（6/8桁HEX）で、パレット色の最初以外のテーマの値を設定する。`color: null` で値を外し、`color` を使うようにする。最初のテーマの値は `set_palette_color` で変える。
- `set_frame_theme`: `id`・`theme` でフレームのテーマを指定し、自身と子孫の色参照をそのテーマで解決する。`theme: null` で指定を外し、親のテーマに従う。

色は直接の6/8桁HEXか、`{ "type": "palette", "id": "pc_..." }` のパレット参照で指定できる。参照の ID は `list_palette` で得る。名前を変えても参照は ID で解決されるため壊れない。`get_state` はテーマ名の一覧 `themes` も返す。パレット一覧の各色はテーマごとの値 `themes` を含み、フレームの要素参照はテーマの指定 `theme` を含む。`get_state` / `get_element` は色参照とパレット一覧（解決後の HEX）を返し、編集画面・PNG と同じ色に解決する。参照を直接指定へ戻すには、その色に直接 HEX を指定し直す。存在しない ID への参照は保存・読み込みで拒否する。

### コンポーネントとインスタンス

- `list_components`: 文書のコンポーネント定義（`id`・`name`・子要素ツリー、組み合わせを持つ定義は `properties`・`variants`）を一覧取得する。
- `create_component`: `sourceId`（フレームの ID）と `name` でコンポーネント定義を作成する。フレームと子要素から新しい ID の定義ツリーを複製する。
- `rename_component`: 表示名を変更する。参照は ID で行うため、名前変更でインスタンスの参照は壊れない。
- `remove_component`: 未使用の定義を削除する。インスタンスが参照している定義は拒否する（先に `detach_instance` または削除が必要）。
- `duplicate_component`: 定義を複製し、定義と子ツリーに新しい ID を割り当てる。
- `add_instance`: `componentRef`・`x`・`y`（省略可能な `variant`・`width`・`height`・`parentId`・`name`）でインスタンスを配置する。`variant` は組み合わせ（全属性の値、例 `{ "state": "active" }`）で、省くと定義の最初の組み合わせで描く。幅・高さの省略時は、選んだ組み合わせで描いたときの定義の寸法を使う。インスタンスの要素参照は選んだ組み合わせ `variant` を返す。
- `set_instance_override`: `id`（インスタンス）・`childId`（定義の子要素 ID、または入れ子のインスタンスの中を指す `入れ子のインスタンスID/子のID`）・`override`（指した要素と同じ形の部分的な差分）で上書きを重ねる。例：`{ "layoutPositioning": "absolute", "x": 12, "style": { "fill": "#ff0000", "stroke": { "dash": [4, 2] } } }`。`style`・`style.stroke`・`style.border`・`style.filters`・`variableRefs` は今の上書きに属性ごとに重ね、それ以外は丸ごと置き換える。省略可能な指定は `null` で外す（`theme`・`annotation`・`paddingRef`・`gapRef`・`variableRefs` の各属性・`style.stroke.dash`・`style.border` の各辺）。`id`・`type`・`children`・フレームの `slot`・矩形と楕円の `isMask`・入れ子のインスタンスの `componentRef`・`overrides`・`slots` は上書きできず、定義のルートは指せない。重ねた結果が要素として正しくなければ（範囲外の値、種類に合わない属性、ないテーマ・変数・共通余白・書体・アイコンの参照など）エラーになり、何も変えない。形と重ね方の規則は [文書形式](document-format.md) のとおり。
- `reset_instance_override`: 指定した子（パスも可）の上書きを外し、定義側の値へ戻す。`paths`（`.` 区切りの属性パスの配列。例：`["style.stroke.color", "x"]`）を渡すと、その属性の上書きだけを外し、ほかの上書きは残す。空になったオブジェクトは外す。上書きしていない属性や存在しない子はエラーになる。
- `detach_instance`: インスタンスをその時点の解決済み表示のまま通常要素へ切り離す。切り離したツリーには新しい ID を割り当てる。
- `set_repeat`: `id`（フレーム）・`repeat` で、フレームの子の後にコンポーネントを行の数だけ並べる。`repeat` は `componentRef`・`fields`（`name`・`target`・`attribute`）・`rows` を持ち、書き方は [document-format.md](document-format.md) の `repeat` と同じ。渡した内容で全体を置き換え、`null` で外す。子を自由に置くフレームに新しく付けると、縦並びの自動レイアウトになる。
- `expand_repeat`: `id` のフレームの繰り返しを、行ごとの通常のインスタンスに変える。見た目は変わらない。
- `set_component_slot`: `componentId`・`nodeId`（定義の中のフレーム）・`slot`（真偽値）で、定義のフレームに slot の印を付ける・外す。子は既定の中身になる。外すと、そのフレームを指していたインスタンスの差し替えも外れる。
- `fill_slot`: `id`（インスタンス）・`slotId`（slot のフレームの ID、入れ子は `入れ子のインスタンスID/slotのID`）・`nodeIds` で、slot の中身を文書の要素に差し替える。要素は元の場所から移し、ID はそのまま保つ。前の中身のうち `nodeIds` に含めなかったものは消える。空の配列で slot を空にする。インスタンス自身やその親は入れられない。差し替えた中身の要素は要素一覧に並び（`parentId` はインスタンス）、普段のツールで個別に編集できる。インスタンスの要素参照は `slots`（slot ごとの直下の要素 ID）を返す。
- `reset_slot`: `id`・`slotId` で差し替えを外し、定義の既定の中身に戻す。差し替えていた中身は消える。
- `add_component_property`: `componentId`・`name`・`values`（値の配列）で属性を足す。今ある組み合わせと、組み合わせを選んでいるインスタンスには最初の値が入る。属性の無いコンポーネントでは、今の見た目が最初の値の組み合わせになる。属性名の重複・値の重複はエラー。
- `update_component_property`: `componentId`・`name` と、`newName`（新しい属性名）・`values`（値の一覧、表示の順）・`renames`（今の値 → 新しい値）のどれかで属性を変える。名前と値の付け替えは組み合わせとインスタンスにも反映する。組み合わせが使っている値を外す変更、組み合わせが重複する変更はエラー。
- `remove_component_property`: `componentId`・`name` で属性を外し、組み合わせとインスタンスからもその値を外す。外すと同じになる組み合わせがあればエラー（先に `remove_component_variant`）。最後の属性は、組み合わせが1つで差分が無いときだけ外せ、外すと組み合わせの無いコンポーネントに戻る。
- `add_component_variant`: `componentId`・`values`（全属性の値）で組み合わせを足す。差分は空で、既定のツリーと同じ見た目から始まる。宣言していない属性・値、重複はエラー。
- `remove_component_variant`: `componentId`・`values` で組み合わせを外す。使っているインスタンス（`variant` を省いて最初の組み合わせで描いているものを含む）がある組み合わせと、最後の組み合わせはエラー。
- `set_component_variant_override`: `componentId`・`values`・`childId`・`override`（`set_instance_override` と同じ形の差分）で、組み合わせの見た目を定義のツリーへの差分として重ねる。組み合わせの差分は定義のルートも指せる。インスタンスの上書きは差分より優先する。
- `reset_component_variant_override`: `componentId`・`values`・`childId`（省略可能な `paths`。`.` 区切りの属性パスの配列）で組み合わせの差分を外す。
- `set_instance_variant`: `id`（インスタンス）・`values` で組み合わせを切り換える。`values` は今の組み合わせに重ねるので、変える属性だけを指定できる。定義に無い組み合わせはエラー。インスタンスの上書きはそのまま残る。幅・高さが今の組み合わせの寸法のままなら、新しい組み合わせの寸法に合わせる。

`get_state` を呼び、続けて `add_element` で名前付き矩形を追加する。返された名前と ID を使って `rename_element`・`move_element` を呼ぶと、画面にも変更が反映される。画面の「元に戻す」で操作を戻せることを確認する。存在しない ID を指定した場合はエラーとなり、ドキュメントは変わらない。

`select_element` の `scrollLeft` / `scrollTop` は、文書原点に対する画面px単位の仮想表示オフセット。負値も返す。DOMのスクロール位置ではなく、画面座標は `文書座標 × zoom − オフセット` で求める。位置は自動レイアウト解決後の文書から計算する。要素・パスの点のドラッグやパン中は、表示位置の変更を拒否する。

### 文書の保存

`save_document` は、開いている文書を `.nodi` ファイルに保存する。確認画面は出さず、ほかの内容を失うおそれがあるときは、保存せずにエラーを返す。

- `path` を省くと、開いているファイルに上書きする。開いたあと（または前に保存したあと）にファイルがほかで変更されていたらエラーになる。アプリの外部変更の確認で「今の内容を残す」を選んでいた場合も同じ。
- `path` を渡すと、新しいファイルに保存する。以後はそのファイルを編集している状態になる。同じ名前のファイルがあればエラーになり、開いているファイル自身を指定した場合も上書きしない。
- `path` は Nodi が動いている OS での絶対パスで、拡張子は `.nodi`。保存先のフォルダは作らない。WSL から Windows 版を使うときは、`C:\...` か `\\wsl.localhost\...` の形で渡す。
- まだファイルのない文書で `path` を省くとエラーになる。
- 成功すると、保存先の `filePath` と、保存した時点のリビジョン `revisionId` を返す。`documentSessionId` は変わらない。
- キャンバスのドラッグ中と、別のファイル操作の途中は保存できない。

### 文書の新規作成と切り替え

`new_document` は空の文書に、`open_document` は `path` の文書に切り替える。どちらも、アプリの1つの画面で開いている文書を置き換える。

- 未保存の変更があればエラーになり、切り替えない。変更を捨てて進む指定はないので、先に `save_document` で保存する。
- `open_document` の `path` は、`save_document` と同じく Nodi が動いている OS での絶対パスで、拡張子は `.nodi`。ファイルがない・形式が正しくないなど、読み込めないときはエラーになり、今の文書のまま変わらない。
- 成功すると、切り替え後の `documentSessionId`・`filePath`・`documentName` を返す。Undo / Redo の履歴は新しく始まる。
- 新しい文書にはまだファイルがない。最初の `save_document` で `path` を渡す。
- キャンバスのドラッグ中と、別のファイル操作の途中は切り替えられない。

### 編集画面の撮影

`capture_canvas` は、編集画面のキャンバスに今表示しているものを、OS の WebView の撮影機能で撮る。PNG 書き出し（Canvas2D で描き直した成果物の画像）とは別の、画面に出ている表示そのもの。

- `{}` で、キャンバスに今表示している範囲を撮る。
- `{ "frameId": "nd_..." }` で、そのフレーム（入れ子のフレームも可）の範囲だけを撮る。フレーム全体が余白なしで収まる倍率（等倍を超えて拡大しない）に一時的にパン・ズームして撮り、撮り終えたら（失敗したときも）元の表示に戻す。選択は変えない。重なっているほかの要素は画面と同じように写り、フレームの外にはみ出す影などは写らない。存在しない ID やフレームでない要素はエラーになる。要素をドラッグしている間も、表示を動かせないためエラーになる。

- 対応する OS は Windows（WebView2 の `CapturePreview`）と macOS（WKWebView の `takeSnapshotWithConfiguration:completionHandler:`）。ほかの OS では別の方式に切り替えず、撮影できないことをエラーで返す。
- 撮るのはキャンバスの範囲だけ。キャンバスに浮かせたチップ・通知・プレビューは、撮るあいだだけ隠す。フレームの名前は写る。
- 選択枠・つまみ・寸法の札・ガイド・描いている途中の形は、既定では撮るあいだだけ隠す。`includeOverlays: true` を渡すと、画面と同じように写す（`frameId` と一緒に使える）。
- フォント・画像の読み込みと描画が終わるのを待ってから撮る。読み込めない画像は、編集画面と同じく読み込めないまま写る。
- 文書・Undo/Redo 履歴・未保存状態・選択・表示位置は変えない。前の撮影が終わる前に呼ぶとエラーになる。
- 画像の長辺は 1568px に収め、超えるときは縮小する。Claude が通常の解像度で読む長辺の上限で、tool_result の画像は自動で縮小されず大きすぎるとエラーになるため（[Vision](https://platform.claude.com/docs/en/build-with-claude/vision)）。

応答は、画像（`type: "image"`・`mimeType: "image/png"`）と、次の数値を JSON で書いた文字の2つ。

| 項目 | 意味 |
| --- | --- |
| `frameId` | 指定して撮ったフレームの ID。今の表示を撮ったときは無い |
| `revisionId` | 撮ったときの文書のリビジョン ID（`list_revisions` の ID） |
| `region` | 画像に写っている文書の範囲（`x`・`y`・`width`・`height`、文書の座標） |
| `zoom` | 撮ったときのキャンバスのズーム倍率（フレームを指定したときは、撮るために動かした倍率） |
| `devicePixelRatio` | 画面の CSS px あたりの物理画素数 |
| `width`・`height` | 画像の大きさ（画素） |
| `scale` | 文書の 1px が画像の何画素か。文書座標 `(x, y)` は画像の `((x − region.x) × scale, (y − region.y) × scale)` に写る |
| `downscale` | 長辺を上限に収めるために掛けた倍率。縮小しなければ 1 |

### フレームの PNG 書き出し

`export_frame_png` は、`{ "frameId": "nd_..." }` のフレームを [PNG 書き出し](export-png.md)と同じ処理で描き、画像で返す。書き出した結果を確かめるときに使う。画面に出ている表示を確かめるときは `capture_canvas` を使う。

- パン・ズーム・選択・表示中のページに関係なく、同じ文書なら同じ画像になる。どの OS でも使える。
- アニメーションは、再生もスクロールもしていない最初の状態で描く。
- ファイルには保存しない。文書・Undo/Redo 履歴・未保存状態・画面の表示は変えない。
- 存在しない ID やフレームでない要素はエラーになる。

応答は画像と、`frameId`・`revisionId`（描いた文書のリビジョン ID）・`width`・`height`（画像の画素数）・`scale`（文書の 1px が画像の何画素か）。長辺が 1568px を超えるときだけ縮小し、`scale` が 1 より小さくなる。

### まとめて実行

`batch` は、複数の編集を1回の呼び出しでまとめて実行する。ノードが多いデザインを移すときなど、呼び出しの回数を減らすのに使う。

- `operations` は `{ "method": ツール名, "args": そのツールの引数 }` の配列（1〜5000 件）。順に実行する。
- 全部成功したときだけ文書に反映する。反映は1回なので、画面の「元に戻す」1回でまとめて戻る。
- 途中で失敗したら何も変えず、`3 番目の操作（move_element）で失敗しました: …` のように、何番目（0 から数える）のどの操作で失敗したかを返す。
- `args` の中の文字列 `"$0"` は 0 番目の操作の結果の `id`、`"$0.width"` は結果の `width` を指す。まだ実行していない操作や、結果にない値を指すとエラーになる。`"$"` で始まる文字列をそのまま渡すときは `"$$"` で始める（先頭の `$` を1つ外す）。
- 結果は `{ results, changed }`。`results` は各操作の結果の配列、`changed` は文書が変わったか。途中の結果の要素の情報には `resolved` を含めない（毎回文書全体を解決しないため）。必要なら、あとで `get_element` を呼ぶ。
- `batch`・`select_element`・`capture_canvas`・`export_frame_png`・`save_document`・`new_document`・`open_document`・`add_font`・`add_image`・`subset_font` は入れられない。

```json
{ "operations": [
  { "method": "add_element", "args": { "type": "frame", "name": "カード", "parentId": "nd_screen", "x": 24, "y": 24, "width": 320, "height": 160 } },
  { "method": "add_element", "args": { "type": "text", "name": "見出し", "content": "今月の売上", "parentId": "$0", "x": 16, "y": 16, "width": 200, "height": 24 } },
  { "method": "set_frame_layout", "args": { "id": "$0", "layoutMode": "vertical", "padding": 16, "gap": 8 } }
] }
```

### 要素のスタイルと v1 の破壊的変更

要素参照（`ElementReference`）は `id`・`name`・`path`・`parentId`・`type`・座標・寸法・表示（`visible`）と、種別ごとの `style` を返す。文字の `content`・`marks`、フレームの `clipContent`、画像の `source` はノード直下にある。画像の `source` は `get_element` で取得でき、要素一覧では省略する。

応答は既定値補完済み。たとえば線なしは `style.stroke: null`、角丸なしは4隅とも 0、標準の文字は `style.fontFamily: "default"`・`fontWeight: 400`・`lineHeight: 1.4`・`letterSpacing: 0`・`writingMode: "horizontal"`・`verticalAlign: "top"` を返す。保存用 JSON ではこれらを省略するが、MCP の応答では省略しない。

スタイル変更ツールの引数は `id` と変更するスタイル項目を直接指定する。`stroke` と `cornerRadii` は、それぞれオブジェクト全体を置換する。

```text
set_shape_style {"id":"nd_...","fill":null,"stroke":{"color":"#123456","width":2}}
set_shape_style {"id":"nd_...","stroke":{"color":"#123456","width":1,"dash":[4,2]}}
set_mask {"id":"nd_...","isMask":true}
set_visible {"id":"nd_...","visible":false}
set_frame_style {"id":"nd_...","fill":"#ffffff","stroke":null,"clipContent":false}
set_image_filters {"id":"nd_...","filters":{"brightness":1.2,"sepia":0.3}}
```

文書の `version` は 1 のまま。未リリースのため、以前の平坦な応答や `background`・`strokeWidth`・`cornerRadius` の引数には互換対応しない。詳細は [文書形式](document-format.md)を参照。

### 履歴の数値照会例

`list_revisions` を `{}` で呼び、応答の `revisions` から `isCurrent: true` の ID を取得する。`get_state` または `get_element` の要素 ID と組み合わせて、次のように照会する（ID は実際の応答に置き換える）。

```text
get_revision_element  {"revisionId":"rev_...","elementId":"nd_..."}
compare_revisions     {"fromRevisionId":"rev_...","toRevisionId":"rev_...","elementId":"nd_..."}
measure_elements      {"revisionId":"rev_...","firstId":"nd_...","secondId":"nd_..."}
```

計測応答には要素の `id`・`name`・`path`（親階層）・`parentId` と、`unit: "px"`、`localOrigin: "parent"`、`absoluteOrigin: "document"` が含まれる。`local` は親フレーム基準、`absolute` と要素間の間隔はドキュメント基準であり、ズームやスクロールには依存しない。比較の `delta` は `to - from` の符号付き値、`gapX` / `gapY` は重ならない軸の非負の距離。詳細は [リビジョンと数値計測](revision-history.md)を参照。

照会は編集履歴・未保存状態を変えない。無効な引数や存在しない時点・要素は MCP ツールエラーとして返る。リビジョンはアプリ起動中のメモリにだけ存在し、別のドキュメントを開くと入れ替わる。

キャンバスで要素をドラッグしている間は、プレビューを上書きしないよう MCP の編集ツールはエラーを返す。照会ツールは引き続き利用でき、ドラッグ終了後に編集を再試行できる。

## Nodi を使った変更の PR

MCP サーバーは接続時の指示と編集ツールの説明で、利用側の AI に次を伝える。

- 画面デザインや実装を変更して PR を作るときは、変更前・後の実画面を同じ画面・ビューポート・データで撮影し、PR 本文に `![Before](URL)` と `![After](URL)` として添付する。
- 画像は人間のレビュー用。AI は目視だけで正しさを判断せず、ID、座標、寸法などの数値とテストでも検証する。
- 撮影・添付ができない場合は画像を捏造せず、PR 作成前に利用者へ伝える。画面に変化のない PR はその理由を記載する。

MCP の指示は利用側クライアントへの依頼であり、利用側の `gh pr create` を技術的に止めるものではない。厳格に必須化する場合は、その利用側リポジトリの PR チェックが必要になる。
