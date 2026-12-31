import type { ExportFormat } from "@/export/saveExport.ts";
import type { Alignment, BlurPatch, FrameLayoutPatch, IconPatch, InteractionsPatch, LayerDirection, LayoutPositioning, NotePatch, SelectionSpacing, SizeAxis, SizeConstraintPatch, SkewPatch, SpacingAxis, TextIconAlignment } from "@/document/commands/index.ts";
import { type BlendMode, type ComponentDefinition, type ComponentVariant, type DocumentNode, type EmbeddedFont, type FrameStyle, type Geometry, type Grain, type ImageStyle, type InstanceOverride, type Page, type PathFillRule, type PinnedEdge, type RectangleStyle, Repeat, type Shadow, type ShapeOperation, type SharedTextStyle, type SpacingToken, type TextMarkRangeEdit, type TextStylePatch, type Variable, type VariableTarget, type VectorPathCommand } from "@/document/types";

/** インスタンスの中の要素の上書きを、ふだんのプロパティで編集している状態。 */
export interface OverrideEditing {
  /** 見出しの上の行に出す、戻る先（インスタンス）の名前。 */
  instanceName: string;
  /** 定義の要素に、入れ子のインスタンスから受けた値と上書きを重ねた要素。欄にはこの値を出す。 */
  node: DocumentNode;
  override?: InstanceOverride;
  /** 定義の中で、要素の親が自動レイアウトのフレームか。 */
  inAutoLayout: boolean;
  onBack(): void;
  onResetAll(): void;
  /** 属性パス（`.` 区切り）ごとに上書きを外す。 */
  onReset(paths: string[]): void;
}

export interface InspectorProps {
  selected?: DocumentNode;
  selectedCount?: number;
  spacingTokens?: SpacingToken[];
  onRename(name: string): void;
  /** `shown` は欄に出していた位置と大きさ。内容に合わせる向きは解決後の大きさを出す。 */
  onGeometry(geometry: Geometry, shown: Geometry): void;
  /** 選択要素の解決後の位置と大きさ（自動レイアウトや内容に合わせたあとの値）。 */
  shownGeometry?: Geometry;
  /** 選択要素の親が自動レイアウトのフレームか。絶対位置の切り替えを出す。 */
  inAutoLayout?: boolean;
  /** 選択要素が最上位のフレームの直接の子か。画面に固定する欄を出す。 */
  pinnable?: boolean;
  onPinnedEdge?(edge: PinnedEdge | null): void;
  onLayoutPositioning?(positioning: LayoutPositioning, shown?: Geometry): void;
  /** 文書に埋め込んだフォントのファミリ名。 */
  fontFamilies?: readonly string[];
  /** 文書に埋め込んだフォント。字形のない文字を調べる。 */
  fonts?: readonly EmbeddedFont[];
  onRotation(rotation: number): void;
  /** メモには出さない。 */
  onSkew?(patch: SkewPatch): void;
  onOpacity(opacity: number): void;
  onShadows(shadows: Shadow[]): void;
  onBlurs(patch: BlurPatch): void;
  onGrain(grain: Grain | null): void;
  onBlendMode(mode: BlendMode | "normal"): void;
  onMask(isMask: boolean): void;
  onTextContent(content: string): void;
  /** 選んでいる要素の表示を切り換える（「⋯」メニューの「隠す／表示する」）。 */
  onToggleVisible?(): void;
  /** 選んでいる要素を、それぞれの中心で左右（x）か上下（y）に裏返す。 */
  onFlip?(axis: "x" | "y"): void;
  /** 選んでいる要素の注記を付け替える。null で外す。 */
  onAnnotation?(annotation: string | null): void;
  /** 操作で起きることを、変えるきっかけだけ渡して変える。null で外す。 */
  onInteractions?(patch: InteractionsPatch): void;
  /** 操作の行き先に選べる画面（最上位のフレーム）。 */
  destinations?: readonly { id: string; name: string }[];
  /** 文書のテーマ名。空ならフレームのテーマの節を出さない。 */
  themes?: readonly string[];
  /** 選んでいる要素が指定しないときに従うテーマ。 */
  inheritedTheme?: string;
  /** フレームのテーマ。null で指定を外す（親に従う）。 */
  onFrameTheme?(theme: string | null): void;
  /** 文書の数値とフォントの変数。 */
  variables?: readonly Variable[];
  /** 選んでいる要素の属性から変数を参照する。null で参照を外す。 */
  onBindVariable?(target: VariableTarget, id: string | null): void;
  /** 文書の文字スタイル。 */
  textStyles?: readonly SharedTextStyle[];
  /** 選んでいるテキストに文字スタイルを当てる。null でつながりを外す。 */
  onApplyTextStyle?(id: string | null): void;
  /** 選んでいるテキストの書式から文字スタイルを作って当てる。 */
  onCreateTextStyle?(): void;
  /** 選んでいる要素を移せる、ほかのページ。 */
  moveToPage?: { pages: readonly Page[]; move(id: string): void };
  /** 最近使ったアイコン。アイコンの選択肢に並べる。 */
  recentIcons?: readonly string[];
  /** アイコンを選んだとき（最近使ったものに入れる）。 */
  onUseIcon?(name: string): void;
  /** アイコンの名前・色・線の太さを変える。 */
  onIcon?(patch: IconPatch): void;
  /** インスタンスの要素の表示の上書きを外す。 */
  onResetOverrideVisibility?(childId: string): void;
  /** メモの本文と、PNG 書き出しに含めるか。 */
  onNote?(patch: NotePatch): void;
  onTextStyle(style: TextStylePatch): void;
  onTextMarkRange(edit: TextMarkRangeEdit): void;
  onShapeStyle(style: Partial<RectangleStyle>): void;
  onFrameStyle(style: Partial<FrameStyle>): void;
  onFrameLayout(patch: FrameLayoutPatch): void;
  onSizeConstraint(axis: SizeAxis, patch: SizeConstraintPatch, shown?: { width: number; height: number }): void;
  onImageStyle(style: Partial<ImageStyle>): void;
  /** ドラッグしている途中の画像の見た目。履歴に残さず、`onPreviewEnd` で1回の変更として確定するか元に戻す。 */
  onImageStylePreview(style: Partial<ImageStyle>): void;
  onPreviewEnd(commit: boolean): void;
  onPath(patch: { commands?: VectorPathCommand[]; fillRule?: PathFillRule }): void;
  onDuplicate(): void;
  onDelete(): void;
  onReorder(direction: LayerDirection): void;
  onAlign?(alignment: Alignment): void;
  textIcon?: { measurement?: TextIconAlignment; error?: string };
  onAlignTextIcon?(): void;
  spacing?: { x?: SelectionSpacing; y?: SelectionSpacing; error?: string };
  /** 選んだ図形を1つのパスにまとめられるか。 */
  combinable?: boolean;
  onCombine?(operation: ShapeOperation): void;
  onDistribute?(axis: SpacingAxis, mode: "equal" | number): void;
  onExportFrame(format: ExportFormat): void;
  onCopyId(id: string): void;
  onOpenAnimation(id: string): void;
  onAddAnimation(): void;
  exporting: ExportFormat | null;
  onCreateComponent(): void;
  onGoToDefinition(): void;
  componentName?: string;
  componentNode?: DocumentNode;
  components?: readonly ComponentDefinition[];
  onSetOverride(childId: string, patch: InstanceOverride): void;
  /** 上書きの状態で開いている要素。渡すと、見出しを上書きの見出しに替え、ふだんの節で上書きを編集する。編集の操作も上書きへ向けて渡す。 */
  override?: OverrideEditing;
  /** 「上書き」の行を押したときに、その要素（定義の要素の ID か、入れ子は「インスタンスID/子のID」）を上書きの状態で開く。 */
  onOverrideKey?(key: string | null): void;
  /** インスタンスの slot を既定の中身に戻す。 */
  onResetSlot?(key: string): void;
  /** 選んでいるインスタンスの定義の属性と組み合わせ。組み合わせを持たない定義では渡さない。 */
  componentDefinition?: ComponentDefinition;
  /** インスタンスの組み合わせを切り換える。変える属性の値だけを渡す。 */
  onSelectVariant?(values: Record<string, string>): void;
  /** アセットで選んだ組み合わせ。要素を選んでいないときは、この組み合わせの差分を編集する。 */
  editingVariant?: VariantEditing;
  onDetach(): void;
  /** フレームの繰り返しを付け替える。null で外す。渡さなければ繰り返しの節を出さない。 */
  onRepeat?(repeat: Repeat | null): void;
  /** 繰り返しを、行ごとの通常のインスタンスに変える。 */
  onExpandRepeat?(): void;
}

/** 上書きの状態で使う編集の操作。ふだんの操作と同じ形で、上書き（組み合わせの差分）を変える。 */
export type OverrideActions = Partial<InspectorProps> & { onResetAll(): void; onReset(paths: string[]): void };

/** アセットで選んだ組み合わせの編集。 */
export interface VariantEditing {
  component: ComponentDefinition;
  variant: ComponentVariant;
  components: readonly ComponentDefinition[];
  /** 子 `key` の差分を、要素 `base`（定義の要素に差分を重ねた要素）のふだんのプロパティで編集する操作。 */
  overrideActions(key: string, base: DocumentNode): OverrideActions;
}
