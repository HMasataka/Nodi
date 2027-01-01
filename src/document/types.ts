// MCP サーバーは Node でこのファイルを直接読む（src/agent/contracts.ts 経由も含む）。`@/` は Node で解決できないので、値を import しない。

export interface Geometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 回転と反転。反転は要素の中心を軸に、回転より先（要素の座標系）で掛ける。
 * `flipX` は左右、`flipY` は上下に裏返す。反転していない向きは持たない（false を置かない）。
 * `skewX` は横、`skewY` は縦の傾斜（度）。反転と回転の間に掛け、傾斜していない向きは持たない（0 を置かない）。
 */
export interface RotatedGeometry extends Geometry { rotation: number; skewX?: number; skewY?: number; flipX?: true; flipY?: true }
export const SHADOW_KINDS = ["outer", "inner"] as const;
export type ShadowKind = (typeof SHADOW_KINDS)[number];
/**
 * 影。outer は描いた形の外側、inner は内側に落とす。`blur` はぼかしの半径（標準偏差の2倍、CSS の drop-shadow と同じ）、
 * `spread` は影の形を広げる量（負なら縮める）。いずれも px。
 */
export interface Shadow { kind: ShadowKind; color: Color; offsetX: number; offsetY: number; blur: number; spread: number }
export const DEFAULT_SHADOW_KIND: ShadowKind = "outer";
export const DEFAULT_SHADOW_SPREAD = 0;
export const LAYOUT_MODES = ["none", "horizontal", "vertical", "grid"] as const;
export type LayoutMode = (typeof LAYOUT_MODES)[number];
/** グリッドの列幅。`fixed` は px、`fill` は余った幅を分ける割合（未指定は 1）、`hug` は列の中で一番広い子に合わせる。 */
export type GridColumn = { mode: "fixed"; size: number } | { mode: "fill"; size?: number } | { mode: "hug" };
export const DEFAULT_GRID_COLUMNS: readonly GridColumn[] = [{ mode: "fill" }, { mode: "fill" }];
export const MAX_GRID_COLUMNS = 100;
export const LAYOUT_ALIGNMENTS = ["start", "center", "end", "baseline"] as const;
export type LayoutAlignment = (typeof LAYOUT_ALIGNMENTS)[number];
export const LAYOUT_JUSTIFIES = ["start", "center", "end", "space-between"] as const;
export type LayoutJustify = (typeof LAYOUT_JUSTIFIES)[number];
export const SIZE_MODES = ["fixed", "fill", "hug"] as const;
export type SizeMode = (typeof SIZE_MODES)[number];
export interface SizeConstraint { mode: SizeMode; min?: number; max?: number }
export const DEFAULT_SIZE_CONSTRAINT: SizeConstraint = { mode: "fixed" };
export const DEFAULT_LAYOUT_MODE: LayoutMode = "none";
/** 要素の辺。余白と辺線で使う。 */
export const SIDES = ["top", "right", "bottom", "left"] as const;
export type Side = (typeof SIDES)[number];
/** 4辺に同じ値を持つオブジェクト。 */
export const bySide = <T>(value: T) => Object.fromEntries(SIDES.map((side) => [side, value])) as Record<Side, T>;
/** 自動レイアウトのフレームの内側の余白（px）。辺ごとに 0 以上の有限値を持つ。 */
export type Padding = Record<Side, number>;
export const DEFAULT_LAYOUT_PADDING: Padding = { top: 0, right: 0, bottom: 0, left: 0 };
export const DEFAULT_LAYOUT_GAP = 0;
export const DEFAULT_LAYOUT_ALIGNMENT: LayoutAlignment = "start";
export const DEFAULT_LAYOUT_JUSTIFY: LayoutJustify = "start";

export const ANIMATABLE_PROPERTIES = ["x", "y", "scale", "rotation", "opacity"] as const;
export type AnimatableProperty = (typeof ANIMATABLE_PROPERTIES)[number];
export const ANIMATION_TRIGGERS = ["load", "hover", "click", "scroll"] as const;
export type AnimationTrigger = (typeof ANIMATION_TRIGGERS)[number];
export const EASINGS = ["linear", "ease-in", "ease-out", "ease-in-out", "hold"] as const;
export type Easing = (typeof EASINGS)[number];
export const DEFAULT_EASING: Easing = "linear";
export interface Keyframe { time: number; value: number; easing: Easing }
export interface AnimationTrack { property: AnimatableProperty; keyframes: Keyframe[] }
export interface Animation {
  id: string;
  name: string;
  trigger: AnimationTrigger;
  duration: number;
  delay: number;
  repeat: number;
  tracks: AnimationTrack[];
}
/** 新しく足すアニメーションの長さ（ミリ秒）。 */
export const DEFAULT_ANIMATION_DURATION = 1000;
export const DEFAULT_ANIMATION_DELAY = 0;
export const DEFAULT_ANIMATION_REPEAT = 1;

/**
 * 要素が変数を参照できる属性。cornerRadius（4隅まとめて）・strokeWidth（全辺の線）・fontSize は数値の変数、font は書体と太さの組のフォントの変数を参照する。
 * 参照した属性は、描画のたびに変数の値（テーマごとの値を含む）で置き換える。格納する値は既定のテーマの値にそろえる。
 */
export const VARIABLE_TARGETS = ["cornerRadius", "strokeWidth", "fontSize", "font"] as const;
export type VariableTarget = (typeof VARIABLE_TARGETS)[number];
export const DEFAULT_NUMBER_VARIABLE_VALUE = 0;
export type VariableRefs = Partial<Record<VariableTarget, string>>;

/** 画面や部品を分けて置くページ。色やコンポーネントなどは全ページで共有する。 */
export interface Page { id: string; name: string }

/** 文字スタイルがまとめて決める、テキストの書式の項目。 */
export const TEXT_STYLE_FIELDS = ["fontFamily", "fontWeight", "fontSize", "lineHeight", "letterSpacing"] as const;
export type TextStyleField = (typeof TEXT_STYLE_FIELDS)[number];
export type TextStyleRefs = Pick<VariableRefs, "fontSize" | "font">;
/** 名前を付けて文書で共有する文字の書式。テーマによる違いは、参照する変数で表す。値は既定のテーマでの変数の値にそろえる。 */
export interface SharedTextStyle extends Pick<TextStyle, TextStyleField> { id: string; name: string; variableRefs?: TextStyleRefs }
/** テキストが使う文字スタイル。`changed` は要素で直接変えた項目で、文字スタイルに従わない。 */
export interface TextStyleUse { id: string; changed?: TextStyleField[] }

/** 操作で状態を切り替える先の組み合わせ。ホバーで切り替えた状態は、ホバーをやめると元に戻る。 */
export interface VariantAction { type: "variant"; values: Record<string, string> }
/** 何も起こさない。インスタンスで、定義のルートに付けた指定を打ち消すのに使う。 */
export interface NoAction { type: "none" }
/** 操作で起きること。navigate は `frameId` のフレームへ画面を切り替え、back は前の画面に戻る。 */
export type InteractionAction = { type: "navigate"; frameId: string } | { type: "back" } | VariantAction | NoAction;
/** きっかけごとに起きること。 */
export interface Interactions { hover?: VariantAction | NoAction; click?: InteractionAction }

/** `size` は粒の大きさ（px）、`amount` は濃さ（0〜1）。 */
export interface Grain { size: number; amount: number }
/** 粒の大きさの範囲。繰り返す1枚の中に収まり、細かすぎて消えない大きさにする。 */
export const MIN_GRAIN_SIZE = 0.5;
export const MAX_GRAIN_SIZE = 64;

export const BLEND_MODES = ["multiply", "screen", "overlay", "darken", "lighten"] as const;
export type BlendMode = (typeof BLEND_MODES)[number];

export const PINNED_EDGES = ["top", "bottom"] as const;
export type PinnedEdge = (typeof PINNED_EDGES)[number];

export interface NodeGeometry extends RotatedGeometry {
  /** false のとき描画・PNG 書き出し・自動レイアウトから外す。レイヤー一覧には残す。 */
  visible: boolean;
  opacity: number;
  /** 影。前のものほど上に描く（CSS の box-shadow と同じ）。 */
  shadows: Shadow[];
  blur: number;
  /**
   * 下の色との混ぜ方。同じ親の中で先に描いたもの（親のフレームの塗りを含む）とだけ混ざる。
   * 影・ぼかし・マスク・不透明度を適用した結果を、最後に混ぜる。未指定なら混ぜずに重ねる。
   */
  blendMode?: BlendMode;
  /** 紙の粒やかすれのような、明暗の細かい粒。要素が描かれている部分だけに重ね、ぼかしと影より先に付ける。 */
  grain?: Grain;
  widthConstraint: SizeConstraint;
  heightConstraint: SizeConstraint;
  animations: Animation[];
  /**
   * "absolute" のとき、自動レイアウトのフレームの中でも並びから外し、格納した x・y に置く（バッジ・重ねるメニューなど）。
   * 親の並びと内容に合わせる大きさの計算にも入れない。並べ方が none の親の中では効果がない。
   */
  layoutPositioning?: "absolute";
  /**
   * 高さを指定したプレビューで、スクロールしても画面の上端か下端からの距離を保つ。
   * 最上位のフレームの直接の子でだけ効き、編集画面と PNG は置いた位置のまま描く。
   */
  pinnedEdge?: PinnedEdge;
  /** 最上位の要素を置いているページの ID。ページを分けた文書の最上位の要素だけが持つ。 */
  page?: string;
  /** 属性ごとに参照する変数の ID。 */
  variableRefs?: VariableRefs;
  /** 注記。デザインの意図や実装の注意を書く空でない文字列。見た目には影響しない。注記がなければ持たない。 */
  annotation?: string;
  /** 操作で起きること。何もなければ持たない。 */
  interactions?: Interactions;
}

/** 新しく作る要素の、種類によらない属性。 */
export const newNodeAttributes = () => ({
  rotation: 0, visible: true, opacity: 1, shadows: [], blur: 0, widthConstraint: { ...DEFAULT_SIZE_CONSTRAINT }, heightConstraint: { ...DEFAULT_SIZE_CONSTRAINT }, animations: [],
}) satisfies Omit<NodeGeometry, keyof Geometry>;

export interface CornerRadii {
  topLeft: number;
  topRight: number;
  bottomRight: number;
  bottomLeft: number;
}

export interface BorderEdge { color: Color; width: number }
/** 線の端の形。SVG の stroke-linecap と同じ。 */
export const STROKE_CAPS = ["butt", "round", "square"] as const;
export type StrokeCap = (typeof STROKE_CAPS)[number];
/** 線の角の形。SVG の stroke-linejoin と同じ。 */
export const STROKE_JOINS = ["miter", "round", "bevel"] as const;
export type StrokeJoin = (typeof STROKE_JOINS)[number];
/** 塗りの形の縁から見た、線の位置。 */
export const STROKE_ALIGNS = ["inside", "center", "outside"] as const;
export type StrokeAlign = (typeof STROKE_ALIGNS)[number];
/** 全辺の線。`dash` は線と隙間の長さ（px）を交互に並べたもので、省略すると実線。端 `cap` と角 `join` はパスの線だけが持ち、省略は既定（平らな端と尖った角）。`align` の省略は、パスなら中央、それ以外は内側。開いたパスでは無視して中央に描く。 */
/** 線の色のグラデーションの範囲は、塗りと同じく要素の枠に合わせる。 */
export interface Stroke extends Omit<BorderEdge, "color"> { color: SolidOrGradient; dash?: number[]; cap?: StrokeCap; join?: StrokeJoin; align?: StrokeAlign }
export type Border = Partial<Record<Side, BorderEdge>>;
export const MAX_STROKE_DASH_LENGTH = 8;
export interface FillStop { position: number; color: Color }
export interface LinearFill { type: "linear"; start: { x: number; y: number }; end: { x: number; y: number }; stops: FillStop[] }
export interface RadialFill { type: "radial"; center: { x: number; y: number }; radius: number; stops: FillStop[] }
/** 円錐グラデーション。`angle` は色の始まる向きで、上を 0 度とする時計回りの度。 */
export interface ConicFill { type: "conic"; center: { x: number; y: number }; angle: number; stops: FillStop[] }
export const PATTERN_KINDS = ["lines", "grid", "dots"] as const;
export type PatternKind = (typeof PATTERN_KINDS)[number];
/**
 * 繰り返し模様。`spacing` は線や点の中心どうしの間隔、`size` は線の太さか点の直径（px）、`angle` は時計回りの角度で 0 なら横線。
 * 要素の左上を起点に並べ、要素の大きさを変えても間隔と太さは変えない。`background` は下地の色で、null なら透ける。
 */
export interface PatternFill { type: "pattern"; pattern: PatternKind; spacing: number; size: number; angle: number; color: Color; background: Color | null }
/** 間隔の下限（px）。大きな要素に細かい模様を敷いても、引く線の数が増えすぎないようにする。 */
export const MIN_PATTERN_SPACING = 1;
/** 線と文字の色。グラデーションの範囲は、要素の枠に合わせる。 */
export type SolidOrGradient = Color | LinearFill | RadialFill;
/** 塗りの1つ。 */
export type Paint = Color | LinearFill | RadialFill | ConicFill | PatternFill;
/** 図形の塗り。重ねるときは2つ以上の配列にし、前のものほど上に描く。1つなら配列にしない。 */
export type Fill = Paint | Paint[] | null;
export interface ShapeStyle { fill: Fill; stroke: Stroke | null }
export interface BoxStyle extends ShapeStyle { cornerRadii: CornerRadii; border: Border }
export type RectangleStyle = BoxStyle;
export const IMAGE_FITS = ["cover", "contain", "fill"] as const;
export type ImageFit = (typeof IMAGE_FITS)[number];
export interface ImageFilters { brightness: number; contrast: number; saturate: number; grayscale: number; sepia: number; hueRotate: number }
export const DEFAULT_IMAGE_FILTERS: ImageFilters = { brightness: 1, contrast: 1, saturate: 1, grayscale: 0, sepia: 0, hueRotate: 0 };
export interface ImageStyle { fit: ImageFit; focalPoint: { x: number; y: number }; cornerRadii: CornerRadii; filters: ImageFilters }
export type ImageStylePatch = Omit<Partial<ImageStyle>, "filters"> & { filters?: Partial<ImageFilters> };
export const DEFAULT_IMAGE_STYLE: ImageStyle = { fit: "cover", focalPoint: { x: 0.5, y: 0.5 }, cornerRadii: { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 }, filters: DEFAULT_IMAGE_FILTERS };
export const ZERO_CORNER_RADII: CornerRadii = { topLeft: 0, topRight: 0, bottomRight: 0, bottomLeft: 0 };

export const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?$/;

export interface PaletteColor {
  id: string;
  name: string;
  /** 文書の最初のテーマ（テーマがなければ唯一）の値。 */
  color: string;
  /** 最初以外のテーマごとの値。キーはテーマ名。値がないテーマでは `color` を使う。 */
  themes?: Record<string, string>;
  /** 削除済み。参照する要素の見た目を保つため、使われている間だけ残す。 */
  deleted?: true;
}

export interface SpacingToken { id: string; name: string; value: number }

/** パレット色への参照。名前ではなく安定した ID で参照する。 */
export interface PaletteRef {
  type: "palette";
  id: string;
}

/** 色の値。直接の 6/8桁 HEX 指定か、パレット色への参照。 */
export type Color = string | PaletteRef;

export const DEFAULT_RECTANGLE_STYLE: RectangleStyle = {
  fill: "#f3d9c8",
  stroke: { color: "#d9bbaa", width: 1 },
  cornerRadii: { topLeft: 2, topRight: 2, bottomRight: 2, bottomLeft: 2 },
  border: {},
};

export interface RectangleNode extends NodeGeometry {
  id: string;
  name: string;
  type: "rectangle";
  /** 要素の後ろに描いたものを、塗りの形の中だけぼかす標準偏差（px）。ぼかさなければ持たない。 */
  backdropBlur?: number;
  isMask: boolean;
  style: BoxStyle;
}

export interface EllipseNode extends NodeGeometry {
  id: string;
  name: string;
  type: "ellipse";
  /** 要素の後ろに描いたものを、塗りの形の中だけぼかす標準偏差（px）。ぼかさなければ持たない。 */
  backdropBlur?: number;
  isMask: boolean;
  style: ShapeStyle;
}

export type VectorPathCommand =
  | { kind: "move" | "line"; x: number; y: number }
  | { kind: "cubic"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { kind: "close" };
/** 図形を1つのパスにまとめる方法。合体・型抜き・交差。 */
export const SHAPE_OPERATIONS = ["union", "subtract", "intersect"] as const;
export type ShapeOperation = (typeof SHAPE_OPERATIONS)[number];
export const PATH_FILL_RULES = ["nonzero", "evenodd"] as const;
export type PathFillRule = (typeof PATH_FILL_RULES)[number];
export const DEFAULT_PATH_FILL_RULE: PathFillRule = "nonzero";
export const DEFAULT_PATH_STYLE: ShapeStyle = { fill: null, stroke: { color: "#24383a", width: 2 } };
export interface PathNode extends NodeGeometry {
  id: string;
  name: string;
  type: "path";
  /** 要素の後ろに描いたものを、塗りの形の中だけぼかす標準偏差（px）。ぼかさなければ持たない。 */
  backdropBlur?: number;
  /** 後ろの兄弟を塗りの形で切り抜く。切り抜かなければ持たない。 */
  isMask?: true;
  commands: VectorPathCommand[];
  fillRule: PathFillRule;
  style: ShapeStyle;
}

export interface ImageNode extends NodeGeometry {
  id: string;
  name: string;
  type: "image";
  source: string;
  style: ImageStyle;
}

/** アイコン集。今は lucide のみ。 */
export const ICON_LIBRARIES = ["lucide"] as const;
export type IconLibrary = (typeof ICON_LIBRARIES)[number];
export const DEFAULT_ICON_LIBRARY: IconLibrary = "lucide";
/** アイコン集の形の座標の大きさ（lucide は 24×24）。 */
export const ICON_VIEWBOX = 24;

export interface IconStyle {
  /** 線（と塗りの部分）の色。 */
  color: Color;
  /** 線の太さ。アイコン集の 24×24 の座標での値で、アイコンの大きさに合わせて太くなる。 */
  strokeWidth: number;
}

export const DEFAULT_ICON_STYLE = { color: "#272b29", strokeWidth: 2 } satisfies IconStyle;

/** アイコン集の名前で置くアイコン。形は名前から引き、幅と高さに収まるよう縦横比を保って中央に描く。 */
export interface IconNode extends NodeGeometry {
  id: string;
  name: string;
  type: "icon";
  library: IconLibrary;
  icon: string;
  style: IconStyle;
}

export const IMAGE_SOURCE_PATTERN = /^data:image\/(?:png|jpeg|webp|svg\+xml)(?:;base64)?,.+$/s;
export const MAX_IMAGE_SOURCE_LENGTH = 8_000_000;
/** 取り込む画像ファイルの大きさの上限。 */
export const MAX_IMAGE_FILE_BYTES = 5_000_000;

export interface FrameStyle extends BoxStyle {
  clipContent: boolean;
}

export const DEFAULT_FRAME_STYLE: BoxStyle = { fill: "#ffffff", stroke: null, cornerRadii: ZERO_CORNER_RADII, border: {} };

/** 組み込みの書体。OS のフォントの候補を並べたもので、文書に埋め込まずに使える。 */
export const TEXT_FONT_FAMILIES = ["default", "system", "serif", "monospace"] as const;
export type BuiltinFontFamily = (typeof TEXT_FONT_FAMILIES)[number];
/** テキストの書体。組み込みの書体か、文書に埋め込んだフォントのファミリ名。 */
export type TextFontFamily = string;
export const DEFAULT_TEXT_FONT_FAMILY: BuiltinFontFamily = "default";

export const FONT_STYLES = ["normal", "italic"] as const;
export type FontStyle = (typeof FONT_STYLES)[number];

/**
 * 文書に埋め込んだフォントファイル（ttf・otf）。同じ `family` に太さ・斜体の違うファイルを複数持てる。
 * 可変フォントは `weight` に対応する太さの範囲を持つ。
 */
export interface EmbeddedFont {
  id: string;
  family: string;
  style: FontStyle;
  /** 対応する太さの範囲 [最小, 最大]。太さごとのファイルは同じ値。 */
  weight: [number, number];
  /** `data:font/ttf;base64,…` か `data:font/otf;base64,…`。 */
  source: string;
}

export const FONT_SOURCE_PATTERN = /^data:font\/(?:ttf|otf);base64,[A-Za-z0-9+/]+={0,2}$/;
/** 埋め込むフォントデータの上限（文字数）。和文の可変フォント（10MB 程度）まで入る。 */
export const MAX_FONT_SOURCE_LENGTH = 16_000_000;
/** 文字の太さとして指定できる値。 */
export const FONT_WEIGHTS = [100, 200, 300, 400, 500, 600, 700, 800, 900] as const;
export const DEFAULT_TEXT_FONT_WEIGHT = 400;
export const DEFAULT_TEXT_LINE_HEIGHT = 1.4;
export const DEFAULT_TEXT_LETTER_SPACING = 0;

export const REPEAT_ATTRIBUTES = ["content", "fill", "visible", "variant"] as const;
/** 行の値を入れる属性。文字・塗り（文字とアイコンでは色）・表示・入れ子のインスタンスの組み合わせ。 */
export type RepeatAttribute = (typeof REPEAT_ATTRIBUTES)[number];
/** 項目の値。属性に合わせて、文字列・塗り・真偽値・組み合わせ（属性名から値）のどれか。 */
export type RepeatValue = string | boolean | Fill | Record<string, string>;
/** データの項目。`target` はコンポーネントの中の要素（書き方はオーバーライドのキーと同じ）。省くとコンポーネント自体の組み合わせを選ぶ。 */
export interface RepeatField { name: string; target?: string; attribute: RepeatAttribute }
/** コンポーネントの繰り返し。行は項目の名前から値を引く。行にない項目は定義の値のまま描く。 */
export interface Repeat { componentRef: string; fields: RepeatField[]; rows: Record<string, RepeatValue>[] }

export interface FrameNode extends NodeGeometry {
  id: string;
  name: string;
  type: "frame";
  /** 要素の後ろに描いたものを、塗りの形の中だけぼかす標準偏差（px）。ぼかさなければ持たない。 */
  backdropBlur?: number;
  style: BoxStyle;
  clipContent: boolean;
  layoutMode: LayoutMode;
  padding: Padding;
  gap: number;
  paddingRef?: string;
  gapRef?: string;
  /** 横並びの子を、幅に入らなければ次の行へ折り返す。 */
  layoutWrap: boolean;
  /** 折り返した行どうしと、グリッドの行どうしの間隔。未指定なら gap と同じ。 */
  rowGap?: number;
  /** グリッドの列。未指定なら同じ幅の2列。 */
  gridColumns?: GridColumn[];
  /** グリッドの行の高さ（px）。未指定なら行ごとに内容に合わせる。 */
  gridRowHeight?: number;
  /** フレーム自身と子孫の色参照を解決するテーマ。未指定なら親に従い、最上位では文書の最初のテーマ。 */
  theme?: string;
  /** コンポーネントの定義の中で、インスタンスごとに中身（子）を差し替えられる場所にする。子は既定の中身。 */
  slot?: true;
  /** 子の後に、コンポーネントを行の数だけ並べる。並べ方はフレームの自動レイアウトに従う。 */
  repeat?: Repeat;
  alignItems: LayoutAlignment;
  justifyContent: LayoutJustify;
  children: DocumentNode[];
}

export const TEXT_ALIGNS = ["left", "center", "right", "justify", "justify-all"] as const;
export type TextAlign = (typeof TEXT_ALIGNS)[number];

/** OpenType の字形の機能。等幅数字（tnum）と文字詰め（palt）。 */
export const FONT_FEATURES = ["tnum", "palt"] as const;
export type FontFeature = (typeof FONT_FEATURES)[number];

/** 書式の変更。`maxLines` と `fontFeatures` は null で外す。 */
export type TextStylePatch = Partial<Omit<TextStyle, "maxLines" | "fontFeatures">> & { maxLines?: number | null; fontFeatures?: readonly FontFeature[] | null };

export const VERTICAL_ALIGNS = ["top", "middle", "bottom"] as const;
export type VerticalAlign = (typeof VERTICAL_ALIGNS)[number];

export const WRITING_MODES = ["horizontal", "vertical"] as const;
export type WritingMode = (typeof WRITING_MODES)[number];

export interface TextStyle {
  fontSize: number;
  color: SolidOrGradient;
  /** 文字の輪郭の外側に付ける線。すべての文字の線を先に描き、その上に文字を重ねる。 */
  stroke: BorderEdge | null;
  /** 行の中での揃え。justify は折り返した行の両端を枠にそろえ、justify-all は段落の最後の行もそろえる。縦書きでは、left・center・right を上・中央・下の揃えとして扱う。 */
  textAlign: TextAlign;
  /** 枠の中での行のまとまりの位置。縦書きでは、top・middle・bottom を右・中央・左として扱う。枠に収まらなければ、どれでも先頭の行から描く。 */
  verticalAlign: VerticalAlign;
  /** 使う字形の機能。並びは `FONT_FEATURES` の順で重ならない。未指定なら使わない。書体が持たない機能は効かない。 */
  fontFeatures?: FontFeature[];
  /** 描く行数の上限。超えた分は描かず、最後の行の末尾に「…」を付ける。未指定なら制限しない。 */
  maxLines?: number;
  /** 組み方向。縦書きでは行を右から左へ進め、高さで折り返す。 */
  writingMode: WritingMode;
  fontFamily: TextFontFamily;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
}

export const DEFAULT_TEXT_STYLE: TextStyle = {
  fontSize: 16,
  color: "#272b29",
  stroke: null,
  textAlign: "left",
  verticalAlign: "top",
  writingMode: "horizontal",
  fontFamily: DEFAULT_TEXT_FONT_FAMILY,
  fontWeight: DEFAULT_TEXT_FONT_WEIGHT,
  lineHeight: DEFAULT_TEXT_LINE_HEIGHT,
  letterSpacing: DEFAULT_TEXT_LETTER_SPACING,
};

export interface TextMark {
  start: number;
  end: number;
  color?: Color;
  fontWeight?: number;
  fontSize?: number;
  fontFamily?: TextStyle["fontFamily"];
  underline?: true;
  strikethrough?: true;
  /** 範囲の文字に振るルビ。範囲はひとまとまりで、途中では装飾を分けない。 */
  ruby?: string;
  code?: true;
}

export interface TextMarkPatch {
  color?: Color | null;
  fontWeight?: number | null;
  fontSize?: number | null;
  fontFamily?: TextStyle["fontFamily"] | null;
  underline?: boolean;
  strikethrough?: boolean;
  ruby?: string | null;
  code?: boolean;
}

export interface TextMarkRangeEdit {
  content: string;
  start: number;
  end: number;
  patch: TextMarkPatch;
}

export interface TextNode extends NodeGeometry {
  id: string;
  name: string;
  type: "text";
  /** 後ろの兄弟を文字の形で切り抜く。切り抜かなければ持たない。 */
  isMask?: true;
  content: string;
  style: TextStyle;
  /** 使っている文字スタイル。従う項目の値も `style` に入れておく。 */
  textStyle?: TextStyleUse;
  marks?: TextMark[];
}

/**
 * インスタンスの上書き。指した要素と同じ形の部分的な差分（内部モデルの形）。
 * 重ね方と上書きできない属性は `src/document/overrides.ts` と docs/document-format.md のとおり。
 */
export type InstanceOverride = Record<string, unknown>;

export interface InstanceNode extends NodeGeometry {
  id: string;
  name: string;
  type: "instance";
  componentRef: string;
  overrides: Record<string, InstanceOverride>;
  /** slot に差し替えた中身。キーは定義の slot のフレームを指すパス（オーバーライドと同じ書き方）。 */
  slots?: Record<string, DocumentNode[]>;
  /** 選んだ組み合わせ（属性名から値）。定義の全属性を指定する。省くと定義の最初の組み合わせで描く。 */
  variant?: Record<string, string>;
}

/**
 * キャンバスに置くメモ（付箋）。デザインの要素ではなく、文書の最上位にだけ置ける（フレーム・コンポーネント・slot の中には置けない）。
 * 見た目は固定で、本文だけを持つ。高さは既定で本文に合わせる（heightConstraint が hug）。
 */
export interface NoteNode extends NodeGeometry {
  id: string;
  name: string;
  type: "note";
  content: string;
  /** true のとき、重なるフレームの PNG 書き出しにも描く。false なら編集中のキャンバスにだけ出す。 */
  exportable: boolean;
}

/** メモの見た目。編集画面と PNG 書き出しで同じ値を使う。 */
export const NOTE_STYLE = { padding: 12, fontSize: 12, lineHeight: 16 / 12, cornerRadius: 8, background: "#eae2f8", color: "#3b3b3b" } as const;
export const DEFAULT_NOTE_WIDTH = 240;
/** メモの格納する高さの既定値。表示では本文に合わせて測り直す。 */
export const DEFAULT_NOTE_HEIGHT = 40;

export type DocumentNode = FrameNode | RectangleNode | EllipseNode | PathNode | TextNode | ImageNode | IconNode | InstanceNode | NoteNode;

/** 数値の変数。`deleted` はパレット色と同じく、使われている間だけ残す削除済みの印。`themes` は最初以外のテーマごとの値で、値がないテーマでは `value` を使う。 */
export interface NumberVariable { id: string; name: string; type: "number"; value: number; themes?: Record<string, number>; deleted?: true }
/** フォントの変数。書体（組み込みか埋め込んだフォントのファミリ名）と太さを一組で持つ。 */
export interface FontVariable { id: string; name: string; type: "font"; family: TextFontFamily; weight: number; deleted?: true }
export type Variable = NumberVariable | FontVariable;
export type VariableType = Variable["type"];

/** コンポーネントの属性（例: state）と、取りうる値（例: inactive・active）。 */
export interface ComponentProperty {
  name: string;
  values: string[];
}

/** 属性の値の組み合わせ1つと、その見た目。見た目は定義のツリーへの差分で、キーと値はインスタンスの上書きと同じ。 */
export interface ComponentVariant {
  values: Record<string, string>;
  overrides: Record<string, InstanceOverride>;
}

export interface ComponentDefinition {
  id: string;
  name: string;
  node: DocumentNode;
  /** 属性の一覧。`variants` と一緒に持つ。 */
  properties?: ComponentProperty[];
  /** 組み合わせの一覧。最初の組み合わせが既定。 */
  variants?: ComponentVariant[];
}

export interface Document {
  version: 1;
  children: DocumentNode[];
  palette: PaletteColor[];
  spacing: SpacingToken[];
  components: ComponentDefinition[];
  /** 順に並べたページ。未指定ならページを分けていない。`children` は全ページの最上位の要素を持ち、どのページかは要素の `page` で決まる。 */
  pages?: Page[];
  /** テーマ名の一覧。最初のテーマが既定。空または未指定ならテーマを持たない。 */
  themes?: string[];
  /** 埋め込んだフォント。空または未指定なら組み込みの書体だけを使う。 */
  fonts?: EmbeddedFont[];
  /** 数値とフォントの変数。空または未指定なら持たない。 */
  variables?: Variable[];
  /** 文字スタイル。空または未指定なら持たない。 */
  textStyles?: SharedTextStyle[];
}
