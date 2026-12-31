import { errorMessage } from "../src/document/errors.ts";
import { imageDataUri } from "./image-file.ts";
import { McpServer } from "@modelcontextprotocol/server";
import packageJson from "../package.json" with { type: "json" };
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Result } from "@praha/byethrow";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { agentInputs, type AgentMethod, BATCH_EXCLUDED_METHODS, imagePlacement, MAX_BATCH_OPERATIONS, MAX_CAPTURE_EDGE } from "../src/agent/contracts.ts";
import { createNodiRequest, instanceInputs, type NodiBridgeResponse, type NodiRequest } from "./nodi-instances.ts";
import { DEFAULT_ICON_LIBRARY, DEFAULT_ICON_STYLE, DEFAULT_NOTE_WIDTH, DEFAULT_NUMBER_VARIABLE_VALUE, DEFAULT_SHADOW_KIND, DEFAULT_SHADOW_SPREAD, DEFAULT_TEXT_FONT_FAMILY, DEFAULT_TEXT_FONT_WEIGHT, ICON_LIBRARIES, ICON_VIEWBOX, MAX_IMAGE_FILE_BYTES, STROKE_ALIGNS, STROKE_CAPS, STROKE_JOINS } from "../src/document/types.ts";
import { DEFAULT_STROKE_CAP, DEFAULT_STROKE_JOIN } from "../src/document/stroke.ts";
import { MERGED_OVERRIDE_PATHS, OVERRIDE_EXCLUDED_KEYS } from "../src/document/overridePath.ts";

type ToolSchema = (typeof agentInputs)[keyof typeof agentInputs] | (typeof instanceInputs)[keyof typeof instanceInputs] | (typeof fileInputs)[keyof typeof fileInputs];

type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

/** ファイルを MCP サーバー側で読むツールの入力。アプリへは、読んだ中身を agentInputs の形で送る。 */
const fileInputs = {
  add_font: z.strictObject({ path: z.string().min(1) }),
  add_image: z.strictObject({ path: z.string().min(1), ...imagePlacement }),
};

const textContent = (data: unknown): ToolContent[] => [{ type: "text", text: JSON.stringify(data) }];

const EVIDENCE_NOTE = " PR 作成時は実画面の Before/After 画像を本文に添付し、正しさは数値とテストでも確認する。";

// 上書きできない属性のうち、メモはコンポーネントの中に置けないので説明に入れない。
const { instance: instanceKeys, note: _, ...nodeKeys } = OVERRIDE_EXCLUDED_KEYS;
const commonExcludedKeys = [...new Set(Object.values(nodeKeys).flat())];
const instanceExcludedKeys = instanceKeys.filter((key) => !commonExcludedKeys.includes(key));

const edits = (description: string) => description + EVIDENCE_NOTE;

const instanceDescriptions: Record<keyof typeof instanceInputs, string> = {
  list_instances: "起動中のNodiと現在の文書を一覧取得。接続情報のトークンは返さない",
  select_instance: "一覧で確認したアプリと文書を、このMCPサーバーの操作対象として選択",
};

/** ツールの説明。操作を contracts.ts に足して、ここに書き忘れると型エラーになる。文書を変える操作は `edits` で、PR に画像を添える案内を付ける。 */
const descriptions: Record<AgentMethod, string> = {
  get_state: "開いている Nodi ドキュメントと選択要素、名前と ID の一覧を取得",
  get_element: "ID で要素を取得",
  select_element: "ID で要素を画面上で選択し、境界が見えるようにパン・ズーム。名前・親階層・表示後の座標を返す（ドキュメントは変更しない）",
  capture_canvas: `Nodi の編集画面に今表示しているキャンバスを、OS の WebView の撮影機能で撮って画像で返す（PNG 書き出しとは別の、画面に出ている表示そのもの）。frameId を渡すと、そのフレーム全体が見えるように一時的にパン・ズームしてフレームの範囲だけを撮り、撮り終えたら元の表示に戻す（等倍を超えて拡大しない）。選択枠・つまみ・寸法の札・ガイドは、includeOverlays: true のときだけ画面と同じように写す（既定は写さない）。キャンバスに浮かせたツールバーなどはいつも写さない。画像と一緒に、指定したフレームの frameId・文書のリビジョン revisionId・写っている文書の範囲 region・ズーム倍率 zoom・devicePixelRatio・画像の大きさ width/height・文書の 1px が何画素か scale・長辺を ${MAX_CAPTURE_EDGE}px に収めた縮小の倍率 downscale を返す。文書・履歴・選択・表示位置は変えない。対応する OS は Windows と macOS で、ほかの OS ではエラーを返す`,
  export_frame_png: `frameId のフレームを PNG 書き出しと同じ処理で描き、画像で返す。書き出した結果を確かめるときに使う（画面に出ている表示は capture_canvas）。パン・ズーム・選択に関係なく同じ画像になり、どの OS でも使える。アニメーションは最初の状態で描く。ファイルには保存しない。画像と一緒に、frameId・描いた文書のリビジョン revisionId・画像の大きさ width/height・文書の 1px が何画素か scale を返す（長辺が ${MAX_CAPTURE_EDGE}px を超えるときだけ縮小する）。文書・履歴・選択・表示位置は変えない`,
  save_document: "開いている文書を .nodi ファイルに保存し、保存先 filePath と保存したリビジョン revisionId を返す。path を省くと今のファイルに上書きする（ほかで変更されていたらエラー）。path を渡すと新しいファイルに保存し、以後はそのファイルを編集する。path は Nodi が動いている OS での絶対パスで、拡張子は .nodi。同じ名前のファイルがあればエラーになり、上書きしない",
  new_document: "空の新しい文書に切り替える。未保存の変更があればエラーになり、切り替えない（先に save_document で保存する）。切り替え後の文書の documentSessionId を返し、選び直さずに続けて操作できる",
  open_document: "path の .nodi ファイルを開いて切り替える。path は Nodi が動いている OS での絶対パス。未保存の変更があるとき、ファイルを読み込めないときはエラーになり、今の文書のまま変わらない。切り替え後の文書の documentSessionId を返し、選び直さずに続けて操作できる",
  list_revisions: "現在のドキュメントのリビジョン ID・親 ID・現在/保存済み状態を作成順に取得",
  get_revision_element: "指定時点の要素の親基準座標・回転角・ドキュメント基準の四隅と境界を取得",
  compare_revisions: "同じ要素の2時点の座標・寸法・回転角の符号付き差分を取得",
  measure_elements: "指定時点の2要素間のドキュメント基準の距離・方向・重なりを px で取得",
  check_layout: "frameId のフレームの中を調べ、文字の切れ（clippedTexts）・親フレームからのはみ出し（overflows）・文字同士の重なり（overlappingTexts）を、要素の ID・名前と px の量で一覧する。隠した要素は調べない。意図したはみ出しや重なり（飾り、重ねて出すダイアログなど）は、その要素の ID を ignoreIds に渡して外す。文書は変更しない",
  add_element: edits(`名前付き要素を追加。type: "icon" はアイコン集（library、既定 ${DEFAULT_ICON_LIBRARY}）の名前 icon で置き、存在しない名前はエラー。type: "note" はキャンバスに置くメモ（付箋）で、最上位にだけ置ける（parentId なし）。最上位に置くときは page でページを指定でき、省くと表示中のページに置く。幅の既定は ${DEFAULT_NOTE_WIDTH}、高さは本文に合わせる。exportable: true で重なるフレームの PNG 書き出しにも描く（既定は描かない）`),
  rename_element: edits("ID で要素を改名"),
  move_element: edits("ID で要素を移動"),
  reparent_element: edits("要素を別の親（フレームの ID、null で最上位）へ移し、兄弟の中の位置 index（0 が最背面、省略時は最前面）を決める。parentId: null と page で別のページへ移せる（省くと今のページ）。同じ親なら重なり順だけ変わる。keep: visual（既定）は見た目の位置・回転を保つよう親基準の座標を直し、local は親基準の x・y・回転をそのまま使う。自分自身や子孫の中、フレームでない要素・インスタンスの中へは移せない（slot の中身は fill_slot）"),
  reorder_element: edits("要素の重なり順を同じ親の中で変える。direction: front（最前面）・back（最背面）・forward（1つ前）・backward（1つ後ろ）"),
  set_text_content: edits("ID でテキスト本文を変更"),
  set_element_geometry: edits("ID で要素の親基準 x・y・width・height を変更（px）。hug の向きの大きさを変えるとその向きは fixed になる"),
  set_rotation: edits("ID で要素を中心基準で時計回りに回転（度）"),
  set_skew: edits("ID で要素を中心基準で横（skewX）・縦（skewY）に傾ける。角度は度で、-90 より大きく 90 より小さい値。0 で外し、指定しなかった向きは変えない。正の skewX は下の辺を右へ、正の skewY は右の辺を下へずらす。反転・縦の傾斜・横の傾斜・回転の順に掛かり、x・y・width・height は変わらない。メモは傾けられない"),
  set_flip: edits("ID で要素を中心基準で左右（flipX）・上下（flipY）に反転する。true で裏返し、false で元の向きに戻す。指定しなかった向きは変えない。反転は回転より先に掛かる。メモは反転できない"),
  set_mask: edits("矩形・楕円・パス・テキストをマスクに設定または解除"),
  set_interactions: edits("ID で要素に、プレビューで操作したときに起きることを付ける。変えるきっかけ（hover・click）だけを渡し、null で外す。click は navigate（frameId のフレームへ画面を切り替える）・back（前の画面に戻る）・variant（コンポーネントの状態を values の組み合わせに切り替える）・none（インスタンスで定義の指定を打ち消す）、hover は variant・none。インスタンスの中の要素は set_instance_override の interactions で上書きする"),
  set_annotation: edits("ID で要素に注記（デザインの意図や実装の注意を書く文字列）を付ける。null で外す。見た目には影響しない。メモには付けられない。インスタンスの中の要素の注記は set_instance_override の annotation で上書きする"),
  set_visible: edits("要素を表示するか隠すかを切り替える。隠した要素は描画・PNG 書き出し・自動レイアウトから外れ、レイヤー一覧には残る"),
  set_pinned_edge: edits("最上位のフレームの直接の子を、プレビューでスクロールしても画面の同じ位置に残す。edge は top（画面の上端からの距離を保つ）・bottom（下端からの距離を保つ）で、null で外す。編集画面と PNG は置いた位置のまま描く"),
  set_layout_positioning: edits("自動レイアウトのフレームの子を、並びに従う（auto）か、並びから外して親基準の x・y に置く（absolute）かを切り替える。absolute の子は親の並びと hug の大きさの計算に入らない（バッジ・重ねるメニューなど）。absolute にするときは並びで決まっていた位置と大きさに置く"),
  set_opacity: edits("要素全体の不透明度を0〜1で設定"),
  set_shadows: edits(`要素の影を配列でまとめて置き換える（空の配列で影をなくす）。各影は kind（outer: 外側、inner: 内側、既定 ${DEFAULT_SHADOW_KIND}）・color（直接HEXまたはパレット参照）・offsetX・offsetY・blur（ぼかしの半径）・spread（広げる量、負で縮める、既定 ${DEFAULT_SHADOW_SPREAD}）。前の影ほど上に描く`),
  set_blend_mode: edits("要素を下の色と混ぜて描く。mode は normal（混ぜない）・multiply（乗算）・screen（スクリーン）・overlay（オーバーレイ）・darken（比較・暗）・lighten（比較・明）。混ざるのは、同じ親の中で先に描いたものと親のフレームの塗りだけ"),
  set_grain: edits("紙の粒やかすれのような、明暗の細かい粒を要素全体に重ねる。grain は size（粒の大きさ px、0.5〜64）と amount（濃さ、0 より大きく 1 以下）。要素が描かれている部分だけに付く。null で外す"),
  set_backdrop_blur: edits("フレーム・矩形・楕円・パスの後ろに描いたものを、塗りの形の中だけぼかす（すりガラス）。blur は標準偏差のpxで、0で解除。塗りを半透明にして使う。capture_canvas には写らないので、見た目は export_frame_png で確かめる"),
  set_blur: edits("要素全体のぼかし量をpxで設定"),
  set_shape_style: edits(`矩形・楕円・パスの塗りと線、矩形の角丸を変更（色は直接HEXまたはパレット参照）。線の dash に線と隙間の長さ（px）を並べると破線、省略で実線。align（${STROKE_ALIGNS.join("・")}）は線の位置で、省略時はパスなら中央、それ以外は内側（開いたパスは中央だけ）。パスの線だけ cap（${STROKE_CAPS.join("・")}、既定 ${DEFAULT_STROKE_CAP}）と join（${STROKE_JOINS.join("・")}、既定 ${DEFAULT_STROKE_JOIN}）で端と角の形を指定できる。stroke は丸ごと置き換える`),
  set_path: edits("パスの命令列と塗り規則を変更"),
  set_frame_style: edits("フレームの塗り・内側線・角丸と子要素のクリップを変更（色は直接HEXまたはパレット参照）。線の dash に線と隙間の長さ（px）を並べると破線、省略で実線"),
  set_size_constraint: edits("要素の幅か高さ（axis）のサイズモードを fixed（固定）・fill（親に合わせて伸縮）・hug（内容に合わせる）にし、min・max を指定する（null で外す）。テキストは幅 hug で1行の長さ、幅 fixed・高さ hug で折り返した高さになり、自動レイアウトのフレームは hug で子・余白・間隔から大きさが決まる。hug・fill から fixed にすると解決後の大きさを保つ"),
  set_frame_layout: edits("フレームの余白・間隔を直接値または共通値IDで指定。参照の解除はnull"),
  add_spacing_token: edits("文書に名前付きの共通余白値（px）を追加"),
  rename_spacing_token: edits("共通余白値の表示名を変更"),
  set_spacing_token: edits("共通余白値のpx値を更新し参照先に反映"),
  remove_spacing_token: edits("共通余白値を削除し参照先を直接値へ変換"),
  list_palette: "文書のカラーパレット一覧（id・名前・6/8桁HEX）を取得",
  add_palette_color: edits("カラーパレットに名前付きの色を追加"),
  rename_palette_color: edits("カラーパレットの色の表示名を変更（参照はIDなので壊れない）"),
  set_palette_color: edits("カラーパレットの色の6/8桁HEXを変更し、参照する要素へ一括反映"),
  remove_palette_color: edits("カラーパレットの色を削除し、参照先を直接HEXへ変換"),
  duplicate_palette_color: edits("カラーパレットの色を複製し新しいIDを付ける"),
  list_fonts: "組み込みの書体と、文書に埋め込んだフォント（ID・ファミリ名・斜体・太さの範囲・バイト数）を一覧取得。テキストの fontFamily には組み込みの書体名かファミリ名を指定する",
  add_font: edits("ttf・otf のフォントファイルを path で指定して文書に埋め込む（woff・woff2・ttc は不可）。ファミリ名・太さ（可変フォントは範囲）・斜体はファイルから読む。Google Fonts の「Download family」の zip にある ttf などを渡す。同じファミリ・斜体・太さが既にあればエラー。"),
  add_image: edits(`PNG・JPEG・WEBP・SVG の画像ファイル（${MAX_IMAGE_FILE_BYTES / 1_000_000} MB まで）を path で指定して、文書に埋め込んだ画像要素として追加する。x・y は親基準（parentId を省くと文書の最上位）。width・height を両方省くと元の画像の大きさ、片方だけ省くと縦横比を保った大きさになる。元の大きさを naturalWidth・naturalHeight で返す。フィット・焦点・角丸は set_image_style で変える。`),
  subset_font: edits("埋め込んだフォントの文字を、文書で使っている文字と、かな・英数字・記号・常用漢字に絞って容量を減らす。フォントの ID は新しくなる（結果の id）。絞った後に範囲外の文字を使うと既定の書体で描かれ、テキストの情報の missingCharacters に入る。元に戻すには add_font で元のファイルを取り込み直す"),
  remove_font: edits("埋め込んだフォントを ID で外す。そのファミリの最後のファイルで、使っているテキストかフォントの変数があればエラー（先に書体を変える）"),
  list_variables: "数値とフォントの変数の一覧を取得。数値は value（既定のテーマ）と themes（ほかのテーマごとの値）、フォントは family と weight を持つ",
  add_variable: edits(`変数を追加。type: number は value（0 以上、既定 ${DEFAULT_NUMBER_VARIABLE_VALUE}）、type: font は family（組み込みか埋め込んだフォントのファミリ名、既定 ${DEFAULT_TEXT_FONT_FAMILY}）と weight（既定 ${DEFAULT_TEXT_FONT_WEIGHT}）。名前を省くと「数値 1」「フォント 1」のように付ける`),
  update_variable: edits("変数の name・value（数値の既定のテーマの値）・themes（数値のほかのテーマの値、null で外す）・family・weight を変更。参照している要素の描画も変わる"),
  remove_variable: edits("変数を削除。参照していた要素の属性は、削除前の値のまま固定する"),
  bind_variable: edits("要素の属性から変数を参照する。target: cornerRadius（フレーム・矩形・画像の4隅）・strokeWidth（フレーム・矩形・楕円・パスの線）・fontSize（テキスト）は数値の変数、font（テキストの書体と太さ）はフォントの変数。variableId: null で参照を外し、今の値を残す。参照した属性を set_* で直接変えると参照は外れる"),
  list_text_styles: "文字スタイルの一覧を取得。書体・太さ・サイズ・行高・字間に名前を付けて共有する。variableRefs は参照している変数",
  add_text_style: edits("文字スタイルを追加。fontFamily・fontWeight・fontSize・lineHeight・letterSpacing と、variableRefs（fontSize は数値の変数、font は書体と太さを決めるフォントの変数の ID）を指定できる。省いた項目は新しいテキストと同じ値にする。色は含まない"),
  update_text_style: edits("文字スタイルの name・値・variableRefs（null で参照を外す）を変更。使っているテキストの描画も変わる。値を直接変えると、その項目の変数の参照は外れる"),
  remove_text_style: edits("文字スタイルを削除。使っていたテキストには同じ値と変数の参照を写し、見た目を保つ"),
  apply_text_style: edits("テキストに文字スタイルを当てる。直接変えた項目も文字スタイルの値に戻る。その後 set_text_style などで変えた項目だけが文字スタイルより優先され、要素の textStyle.changed に入る。textStyleId: null でつながりを外し、今の見た目を残す"),
  list_pages: "文書のページの一覧と、画面に表示しているページ shownPage を取得。色・変数・コンポーネントなどは全ページで共有する",
  add_page: edits("ページを末尾に追加。画面に表示しているページは変えない"),
  rename_page: edits("ページの名前を変更"),
  move_page: edits("ページを index 番目（0 が先頭）に並べ替える"),
  remove_page: edits("ページを、置いている要素ごと削除。最後の1ページは削除できない"),
  list_themes: "テーマ名の一覧（ライト・ダークなど、最初が既定）を取得",
  set_themes: edits("テーマ名の一覧を置き換える。最初のテーマが既定で、パレットの色の color がその値になる。外したテーマの色の値は消え、フレームが使っているテーマは外せない"),
  rename_theme: edits("テーマの名前を変え、パレットの色の値とフレームのテーマ指定も付け替える"),
  set_palette_theme_color: edits("パレットの色の、最初以外のテーマの6/8桁HEXを設定する。null で外すと color を使う"),
  set_frame_theme: edits("フレームのテーマを指定し、自身と子孫の色参照をそのテーマで解決する。null で親に従う"),
  search_icons: `アイコン集（今は ${ICON_LIBRARIES.join("・")}）から、名前に語をすべて含むアイコンを探す。add_element の type: "icon" や set_icon に渡す名前を確かめる`,
  set_note: edits("メモの本文 content と、重なるフレームの PNG 書き出しに含めるか exportable を変更"),
  set_icon: edits(`アイコンの名前（同じアイコン集の中）・色・線の太さ（${ICON_VIEWBOX}×${ICON_VIEWBOX} の座標での値、既定 ${DEFAULT_ICON_STYLE.strokeWidth}）を変更。存在しない名前はエラー`),
  set_border: edits("矩形・フレームの4辺の内側線を置換（省略した辺は線なし。角丸に沿って描く。色は直接HEXまたはパレット参照）"),
  set_image_style: edits("画像のフィット・焦点位置・4隅の角丸を変更"),
  set_image_filters: edits("画像の明るさ・コントラスト・彩度・グレースケール・セピア・色相を変更"),
  set_text_style: edits("テキストの文字サイズ・色（単色か、図形の塗りと同じ形の線形・放射状グラデーション。範囲はテキストの枠）・縁取り（stroke。color と width で輪郭の外側に線を付け、null で外す）・揃え・フォント・太さ・行高・字間・組み方向・行の位置・最大行数・字形の機能を変更（色は直接HEXまたはパレット参照）。writingMode が vertical なら縦書きで、textAlign の left・center・right は上・中央・下になる。textAlign の justify は折り返した行の両端を枠にそろえ、justify-all は最後の行もそろえる（1行の項目名の割り付け）。verticalAlign（top・middle・bottom）は枠の中での行のまとまりの位置で、縦書きでは右・中央・左になる。maxLines は描く行数の上限で、超えたら最後の行の末尾に「…」を付ける（本文は変わらない。null で外す）。fontFeatures は tnum（等幅数字）と palt（文字詰め。横書きだけ）の並びで、渡した並びに置き換える（書体が持たない機能は効かない。null で外す）"),
  set_text_marks: edits("テキスト本文の装飾範囲を指定・置換（色・太さ・下線・取り消し線・ルビ・インラインコード。色は直接HEXまたはパレット参照）"),
  batch: edits(`複数の編集を1回の呼び出しでまとめて実行する。operations は { method: ツール名, args: そのツールの引数 } の配列（${MAX_BATCH_OPERATIONS} 件まで）。全部成功したときだけ反映し、Undo の1回でまとめて戻る。途中で失敗したら何も変えず、何番目のどの操作で失敗したかを返す。args の中の "$0" は 0 番目の操作の結果の id、"$0.x" は結果の x を指す（"$$" で始めると $ を1つ外した文字列）。${BATCH_EXCLUDED_METHODS.join("・")} は入れられない。結果の要素の情報には resolved を含めない`),
  combine_shapes: edits("同じ親の矩形・楕円・パスを2つ以上、1つのパスに置き換える。operation: union（合体）・subtract（型抜き。一番下の図形から、上の図形を抜く）・intersect（交差）。塗り・線・効果は一番下の図形を引き継ぎ、元の図形は残らない"),
  delete_element: edits("ID で要素とその子孫を削除"),
  duplicate_element: edits("ID で要素と子孫を複製し、すべてに新しい ID を付ける"),
  list_components: "文書のコンポーネント定義（ID・名前・子要素ツリー・属性と組み合わせ）を一覧取得",
  create_component: edits("フレームと子要素からコンポーネント定義を作成"),
  rename_component: edits("コンポーネント定義の表示名を変更（参照は ID のため壊れない）"),
  remove_component: edits("未使用のコンポーネント定義を削除（使用中は拒否）"),
  duplicate_component: edits("コンポーネント定義を複製し、新しい ID を割り当てる"),
  add_instance: edits("コンポーネント定義を参照するインスタンスを配置。variant で組み合わせ（全属性の値）を選べる"),
  set_instance_override: edits(`インスタンスの子要素に上書きを重ねる。override は指した要素と同じ形の部分的な差分（例 {"layoutPositioning":"absolute","x":12,"style":{"fill":"#ff0000"}}）。${[...MERGED_OVERRIDE_PATHS].join("・")} は属性ごとに重ね、それ以外は丸ごと置き換える。${commonExcludedKeys.join("・")}・入れ子のインスタンスの ${instanceExcludedKeys.join("・")} は上書きできず、定義のルートは指せない。重ねた結果が要素として正しくなければエラー。入れ子のインスタンスの中は childId に「入れ子のインスタンスID/子のID」を指定する`),
  reset_instance_override: edits("インスタンスの子の上書きを外して定義の値へ戻す。paths（. 区切りの属性パス。例 style.stroke.color）を渡すとその属性の上書きだけを外し、ほかの上書きは残す"),
  detach_instance: edits("インスタンスをその時点の表示のまま通常の要素へ切り離す"),
  set_repeat: edits(`フレームの子の後に、コンポーネントを行の数だけ並べる（表・一覧・目盛り）。null で外す。並べ方はフレームの自動レイアウトに従う（自由配置のフレームは縦並びになる）。fields は項目の名前と入れ先で、target は定義の要素 ID（入れ子は「入れ子のインスタンスID/子のID」）、attribute は content（文字）・fill（塗り。文字とアイコンでは色）・visible（表示）・variant（組み合わせ）。target を省いた variant はコンポーネント自体の組み合わせを選ぶ。rows は項目の名前から値を引くオブジェクトの配列で、ない項目は定義の値のまま。例 {"componentRef":"cp_row","fields":[{"name":"品名","target":"nd_title","attribute":"content"}],"rows":[{"品名":"りんご"},{"品名":"みかん"}]}。渡した内容で全体を置き換える`),
  expand_repeat: edits("フレームの繰り返しを、行ごとの通常のインスタンスに変える（見た目は変わらない）"),
  set_component_slot: edits("コンポーネントの定義のフレームに slot の印を付ける・外す。子は既定の中身。外すとそのフレームへの差し替えも外れる"),
  fill_slot: edits("インスタンスの slot の中身を、文書の要素 nodeIds に差し替える（要素は元の場所から移し ID は保つ）。slotId は定義の slot のフレームの ID、入れ子は「入れ子のインスタンスID/slotのID」。空の配列で空にする"),
  reset_slot: edits("インスタンスの slot の差し替えを外し、定義の既定の中身に戻す"),
  add_component_property: edits("コンポーネントに属性（例: state）と値の一覧を足す。今ある組み合わせと組み合わせを選んだインスタンスには最初の値が入る。属性の無いコンポーネントでは今の見た目が最初の組み合わせになる"),
  update_component_property: edits("属性の名前（newName）・値の一覧（values）を変える。renames（今の値→新しい値）で組み合わせとインスタンスの値も付け替える。組み合わせが使っている値は外せない"),
  remove_component_property: edits("属性を外す。外すと同じになる組み合わせがあればエラー。最後の属性は組み合わせが1つで差分が無いときだけ外せる"),
  add_component_variant: edits("組み合わせ（values に全属性の値）を足す。差分は空で既定のツリーと同じ見た目から始まる"),
  remove_component_variant: edits("組み合わせを外す。使っているインスタンスがある組み合わせと、最後の組み合わせは外せない"),
  set_component_variant_override: edits("組み合わせ（values）の見た目を、定義のツリーへの差分で設定する。childId と override の形は set_instance_override と同じ（組み合わせの差分は定義のルートも指せる）"),
  reset_component_variant_override: edits("組み合わせの差分を外す。paths（. 区切りの属性パス）でその属性だけを外す"),
  set_instance_variant: edits("インスタンスの組み合わせを切り換える。values は今の組み合わせに重ねるので変える属性だけ指定できる。インスタンスの上書きは残る"),
};

const methodsOf = <Method extends string>(table: Record<Method, unknown>) => Object.keys(table) as Method[];

export const PR_EVIDENCE_INSTRUCTIONS = [
  "Nodi を使って画面デザインや実装を変更し PR を作る場合、変更前と変更後の実画面スクリーンショットを同じ画面・ビューポート・データで撮影し、PR 本文に ![Before](URL) と ![After](URL) で添付する。",
  "画像は人間のレビュー用。AI はスクリーンショットの目視だけで正しさを判断せず、要素の ID・座標・寸法などの数値とテストでも検証する。",
  "画像を撮影・添付できない場合は捏造せず、PR 作成前に利用者へ知らせる。画面に変化がない PR ではその理由を本文に明記する。",
].join("\n");

export function createNodiMcpServer(request: NodiRequest = createNodiRequest()) {
  const server = new McpServer({ name: "nodi", version: packageJson.version }, { instructions: [
    "最初にlist_instancesで起動中のNodiと文書を確認し、instanceIdとdocumentSessionIdをselect_instanceへ渡してください。文書が切り替わった場合は一覧から選び直してください。",
    PR_EVIDENCE_INSTRUCTIONS,
  ].join("\n") });
  type Call = (args: Record<string, unknown>) => Promise<NodiBridgeResponse>;
  function register(name: string, description: string, inputSchema: ToolSchema, call: Call = (args) => request(name, args), toContent: (data: unknown) => ToolContent[] = textContent) {
    server.registerTool(name, { description, inputSchema }, async (args: unknown) => {
      const response = await call(args as Record<string, unknown>)
        .catch((error: unknown): NodiBridgeResponse => ({ ok: false, error: errorMessage(error) }));
      return { content: response.ok ? toContent(response.data) : textContent({ error: response.error }), isError: !response.ok };
    });
  }
  // 画像は MCP の画像として返し、照合用の数値を文字で添える。
  const pictureContent = (data: unknown): ToolContent[] => {
    const { image, ...details } = data as { image: { mimeType: string; data: string } };
    return [{ type: "image", data: image.data, mimeType: image.mimeType }, ...textContent(details)];
  };
  // 引数をそのままアプリへ送り、結果を文字で返すだけではないツール。
  const special: Partial<Record<AgentMethod, { inputSchema?: ToolSchema; call?: Call; toContent?: (data: unknown) => ToolContent[] }>> = {
    capture_canvas: { toContent: pictureContent },
    export_frame_png: { toContent: pictureContent },
    // フォントは MCP サーバー側でファイルを読み、data URI にしてアプリへ渡す（アプリはファイルのパスを読まない）。
    add_font: { inputSchema: fileInputs.add_font, call: async (args) => {
      const bytes = await readFile(resolve(args.path as string));
      return request("add_font", { source: `data:font/ttf;base64,${bytes.toString("base64")}` });
    } },
    // 画像もフォントと同じく、MCP サーバー側で読んで data URI にして渡す。
    add_image: { inputSchema: fileInputs.add_image, call: async ({ path, ...placement }) => {
      const source = imageDataUri(await readFile(resolve(path as string)));
      return Result.isFailure(source) ? { ok: false, error: source.error.message } : request("add_image", { source: source.value, ...placement });
    } },
  };
  for (const name of methodsOf(instanceDescriptions)) register(name, instanceDescriptions[name], instanceInputs[name]);
  for (const name of methodsOf(descriptions)) {
    register(name, descriptions[name], special[name]?.inputSchema ?? agentInputs[name], special[name]?.call, special[name]?.toContent);
  }
  return server;
}

if (import.meta.main) {
  createNodiMcpServer().connect(new StdioServerTransport()).catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
