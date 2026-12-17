import { PADDING_SIDES } from "@/document/types.ts";
import type { Alignment, FrameLayoutPatch, IconPatch, LayerDirection, LayoutPositioning, NotePatch, SelectionSpacing, SizeAxis, SizeConstraintPatch, SpacingAxis, TextIconAlignment } from "@/document/commands/index.ts";
import type { Animation, ComponentDefinition, ComponentVariant, DocumentNode, EllipseNode, FrameNode, FrameStyle, Geometry, ImageStyle, InstanceOverride, NoteNode, PathFillRule, PathNode, RectangleNode, RectangleStyle, Shadow, SpacingToken, TextMarkRangeEdit, TextStyle, Variable, VariableTarget, VectorPathCommand } from "@/document/types";

import { type ReactNode, useState } from "react";

import { noteLabel } from "@/document/notes.ts";
import { definitionSlots, findVariant, variantLabel } from "@/document/instances.ts";
import { flipShortcutLabel, shortcutLabel } from "@/pages/editor/shortcuts.ts";

import { Button } from "@/pages/editor/components/atoms/Button";
import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { CornerRadiiEditor } from "@/pages/editor/components/molecules/CornerRadiiEditor/CornerRadiiEditor";
import { FillEditor } from "@/pages/editor/components/molecules/FillEditor";
import { FrameLayoutEditor } from "@/pages/editor/components/molecules/FrameLayoutEditor";
import { GeometryEditor } from "@/pages/editor/components/molecules/GeometryEditor";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { LayerIcon } from "@/pages/editor/components/atoms/LayerIcon";
import { NameEditor } from "@/pages/editor/components/atoms/NameEditor";
import { PathPointEditor } from "@/pages/editor/components/molecules/PathPointEditor";
import { Segmented } from "@/pages/editor/components/atoms/Segmented";
import { SelectField } from "@/pages/editor/components/atoms/SelectField";
import { SizeConstraintEditor } from "@/pages/editor/components/molecules/SizeConstraintEditor";
import { TextAppearance } from "@/pages/editor/components/molecules/TextAppearance";
import { TRIGGERS } from "@/pages/editor/components/molecules/TimelineHeader";

import { IconPickerField } from "@/pages/editor/components/molecules/IconPicker";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";
import { ANNOTATION_EDITOR_ID, AnnotationEditor } from "@/pages/editor/components/molecules/AnnotationEditor";
import { blurOnEnter, Field } from "@/pages/editor/components/atoms/Field";
import { DEFAULT_STROKE, hasStroke, StrokeEditor } from "@/pages/editor/components/molecules/StrokeEditor";
import { EffectsEditor, nextEffect } from "@/pages/editor/components/molecules/EffectsEditor";
import { ImageAdjustments, ImageStyleEditor } from "@/pages/editor/components/molecules/ImageStyleEditor";
import { InstanceOverrides, OverrideEditor, overrideTargetOf, VisibilityOverrides } from "@/pages/editor/components/molecules/InstanceOverrides";
import { Menu, type MenuEntry } from "@/pages/editor/components/molecules/Menu";
import { SectionHeader, type SectionHeaderAction } from "@/pages/editor/components/molecules/SectionHeader";

interface InspectorProps {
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
  onLayoutPositioning?(positioning: LayoutPositioning, shown?: Geometry): void;
  /** 文書に埋め込んだフォントのファミリ名。 */
  fontFamilies?: readonly string[];
  onRotation(rotation: number): void;
  onOpacity(opacity: number): void;
  onShadows(shadows: Shadow[]): void;
  onBlur(blur: number): void;
  onMask(isMask: boolean): void;
  onTextContent(content: string): void;
  /** 選んでいる要素の表示を切り換える（「⋯」メニューの「隠す／表示する」）。 */
  onToggleVisible?(): void;
  /** 選んでいる要素を、それぞれの中心で左右（x）か上下（y）に裏返す。 */
  onFlip?(axis: "x" | "y"): void;
  /** 選んでいる要素の注記を付け替える。null で外す。 */
  onAnnotation?(annotation: string | null): void;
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
  onTextStyle(style: Partial<TextStyle>): void;
  onTextMarkRange(edit: TextMarkRangeEdit): void;
  onShapeStyle(style: Partial<RectangleStyle>): void;
  onFrameStyle(style: Partial<FrameStyle>): void;
  onFrameLayout(patch: FrameLayoutPatch): void;
  onSizeConstraint(axis: SizeAxis, patch: SizeConstraintPatch, shown?: { width: number; height: number }): void;
  onImageStyle(style: Partial<ImageStyle>): void;
  onPath(patch: { commands?: VectorPathCommand[]; fillRule?: PathFillRule }): void;
  onDuplicate(): void;
  onDelete(): void;
  onReorder(direction: LayerDirection): void;
  onAlign?(alignment: Alignment): void;
  textIcon?: { measurement?: TextIconAlignment; error?: string };
  onAlignTextIcon?(): void;
  spacing?: { x?: SelectionSpacing; y?: SelectionSpacing; error?: string };
  onDistribute?(axis: SpacingAxis, mode: "equal" | number): void;
  onExportFrame(): void;
  onCopyId(id: string): void;
  onOpenAnimation(id: string): void;
  onAddAnimation(): void;
  isExporting: boolean;
  onCreateComponent(): void;
  onGoToDefinition(): void;
  componentName?: string;
  componentNode?: DocumentNode;
  components?: readonly ComponentDefinition[];
  onSetOverride(childId: string, patch: InstanceOverride): void;
  onResetOverride(childId: string): void;
  /** インスタンスの要素の上書きのうち、指定した属性だけを外す。 */
  onResetOverrideKeys?(childId: string, paths: string[]): void;
  /** 開いている上書きの画面の要素（定義の要素の ID か、入れ子は「インスタンスID/子のID」）。 */
  overrideKey?: string;
  onOverrideKey?(key: string | null): void;
  /** インスタンスの slot を既定の中身に戻す。 */
  onResetSlot?(key: string): void;
  /** 選んでいるインスタンスの定義の属性と組み合わせ。組み合わせを持たない定義では渡さない。 */
  componentDefinition?: ComponentDefinition;
  /** インスタンスの組み合わせを切り換える。変える属性の値だけを渡す。 */
  onSelectVariant?(values: Record<string, string>): void;
  /** アセットで選んだ組み合わせ。要素を選んでいないときは、この組み合わせの差分を編集する。 */
  editingVariant?: Omit<VariantInspectorProps, "fontFamilies" | "recentIcons" | "onUseIcon">;
  onDetach(): void;
}

const KIND_LABELS: Record<DocumentNode["type"], string> = {
  frame: "フレーム", text: "テキスト", image: "画像", rectangle: "矩形", ellipse: "楕円", path: "パス", icon: "アイコン", instance: "インスタンス", note: "メモ",
};

// 見出しの「⋯」メニュー。編集のたびには使わない操作をまとめる。フレームだけが持つ操作は、ほかの種類では押せなくする。
export function moreMenuEntries(node: DocumentNode, selectedCount: number, isExporting: boolean, actions: {
  rename(): void; duplicate(): void; remove(): void; reorder(direction: LayerDirection): void; createComponent(): void; exportFrame(): void; copyId(): void; toggleVisible?(): void;
  flip?(axis: "x" | "y"): void; annotate?(): void;
}): MenuEntry[] {
  // メモはデザインの要素ではないので反転しない。
  const canFlip = Boolean(actions.flip) && node.type !== "note";
  const isFrame = node.type === "frame";
  return [
    // メモは本文の1行目を名前の代わりに出すので、名前を変えない。
    { type: "item", label: "名前を変更", disabled: node.type === "note", onSelect: actions.rename },
    // メモはそれ自体が注記の役割を持つので、注記を付けない。注記は1つの要素ごとに書く。
    { type: "item", label: "注記を付ける", disabled: !actions.annotate || node.type === "note" || selectedCount > 1, onSelect: () => actions.annotate?.() },
    { type: "item", label: "複製", onSelect: actions.duplicate },
    { type: "item", label: node.visible ? "隠す" : "表示する", shortcut: shortcutLabel("toggleVisible"), disabled: !actions.toggleVisible, onSelect: () => actions.toggleVisible?.() },
    { type: "item", label: selectedCount > 1 ? "選択中を削除" : "削除", onSelect: actions.remove },
    { type: "separator" },
    { type: "item", label: "最前面へ", onSelect: () => actions.reorder("front") },
    { type: "item", label: "最背面へ", onSelect: () => actions.reorder("back") },
    { type: "separator" },
    { type: "item", label: "左右に反転", shortcut: flipShortcutLabel("x"), disabled: !canFlip, onSelect: () => actions.flip?.("x") },
    { type: "item", label: "上下に反転", shortcut: flipShortcutLabel("y"), disabled: !canFlip, onSelect: () => actions.flip?.("y") },
    { type: "separator" },
    { type: "item", label: "コンポーネントを作成", disabled: !isFrame, onSelect: actions.createComponent },
    { type: "item", label: isExporting ? "PNG を生成中…" : "PNG に書き出す", disabled: !isFrame || isExporting, onSelect: actions.exportFrame },
    { type: "separator" },
    { type: "item", label: "ID をコピー", onSelect: actions.copyId },
    { type: "note", content: <code className="node-id">{node.id}</code> },
  ];
}

// 「⋯」メニューは、プロパティの列からはみ出さないよう、ボタンの右端にそろえて下に開く。
export function belowAlignedEnd(opener: HTMLElement): { top: number; left: number } {
  const rect = opener.getBoundingClientRect();
  return { top: rect.bottom + 8, left: Math.max(8, rect.right - 200) };
}

// 見た目の節。塗りと線は未設定なら＋で足し、設定済みなら−で外す。角丸は矩形とフレームだけが持つ。
function AppearanceSections({ node, onStyle, binding }: { node: FrameNode | RectangleNode | EllipseNode | PathNode; onStyle(style: Partial<RectangleStyle>): void; binding?: VariableBindings }) {
  const style = node.style;
  const stroked = hasStroke(style);
  const defaultFill = node.type === "frame" ? "#ffffff" : "#d9d9d9";
  return <>
    <Section id="fill" title="塗り" action={style.fill === null
      ? { kind: "add", label: "塗りを追加", onClick: () => onStyle({ fill: defaultFill }) }
      : { kind: "remove", label: "塗りを外す", onClick: () => onStyle({ fill: null }) }}>
      {style.fill !== null && <FillEditor fill={style.fill} onChange={(fill) => onStyle({ fill })} />}
    </Section>
    <Section id="stroke" title="線" action={stroked
      ? { kind: "remove", label: "線を外す", onClick: () => onStyle("border" in style ? { stroke: null, border: {} } : { stroke: null }) }
      : { kind: "add", label: "線を追加", onClick: () => onStyle({ stroke: { ...DEFAULT_STROKE } }) }}>
      {stroked && <StrokeEditor key={node.id} style={style} onChange={onStyle} binding={binding} shape={node.type === "path"} />}
    </Section>
    {"cornerRadii" in style && <Section id="corners" title="角丸">
      <CornerRadiiEditor key={node.id} radii={style.cornerRadii} onChange={(cornerRadii) => onStyle({ cornerRadii })} binding={binding} />
    </Section>}
  </>;
}

const FILL_RULES: readonly { value: PathFillRule; label: string }[] = [{ value: "nonzero", label: "非ゼロ" }, { value: "evenodd", label: "偶奇" }];

// プロパティの見出しの下を置き換えて開く下位の画面。見出しの左で戻る。
function SubScreen({ title, onBack, action, children }: { title: string; onBack(): void; action?: ReactNode; children: ReactNode }) {
  return <div className="sub-screen">
    <div className="sub-screen-heading">
      <button type="button" className="sub-screen-back" onClick={onBack}><Icon name="chevronLeft" /><span>{title}</span></button>
      {action}
    </div>
    {children}
  </div>;
}

// アニメーションの一覧。名前とトリガーの行を並べ、押すとタイムラインでそのアニメーションを開く。設定はタイムラインで行う。
function AnimationList({ animations, onOpen }: { animations: readonly Animation[]; onOpen(id: string): void }) {
  if (animations.length === 0) return null;
  return <div className="animation-rows">
    {animations.map((animation) => <button key={animation.id} type="button" className="animation-row" onClick={() => onOpen(animation.id)}>
      <span className="animation-row-name">{animation.name}</span>
      <span className="animation-row-trigger">{TRIGGERS.find((trigger) => trigger.value === animation.trigger)?.label}</span>
    </button>)}
  </div>;
}

// メモの本文と書き出しの扱い。本文は入力欄から離れたときに確定する。
function NoteFields({ node, onNote }: { node: NoteNode; onNote(patch: NotePatch): void }) {
  const [draft, setDraft] = useState(node.content);
  return <>
    <textarea className="content-editor" value={draft} aria-label="メモの本文" placeholder="メモを入力"
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => { if (draft !== node.content) onNote({ content: draft }); }} />
    <Checkbox label="PNG 書き出しに含める" checked={node.exportable} onChange={(exportable) => onNote({ exportable })} />
  </>;
}

// プロパティの節。見出しと中身を一組にし、節の間は CSS で区切り線を引く。
function Section({ id, title, action, children }: { id: string; title: string; action?: SectionHeaderAction; children: ReactNode }) {
  return <section className="inspector-section" aria-labelledby={`inspector-${id}`}>
    <SectionHeader id={`inspector-${id}`} title={title} action={action} />
    {children}
  </section>;
}

// 複数を選んでいるときの整列と間隔。見出しのすぐ下に置く。
function SelectionTools({ selectedCount, onAlign, textIcon, onAlignTextIcon, spacing, onDistribute }: Pick<InspectorProps, "onAlign" | "textIcon" | "onAlignTextIcon" | "spacing" | "onDistribute"> & { selectedCount: number }) {
  return <Section id="selection" title={`${selectedCount} 個を選択中`}>
    {onAlign && <div className="alignment-actions" aria-label="選択要素の整列">
      {([ ["左", "left"], ["横中央", "centerX"], ["右", "right"], ["上", "top"], ["縦中央", "centerY"], ["下", "bottom"] ] as const).map(([label, alignment]) =>
        <button key={alignment} type="button" className="file-button" onClick={() => onAlign(alignment)}>{label}</button>)}
    </div>}
    {selectedCount === 2 && textIcon && <div className="text-icon-actions" aria-label="文字とアイコンの整列">
      <div className="field-label">文字行とアイコン</div>
      {textIcon.error ? <p className="property-help">{textIcon.error}</p> : <>
        <p className="property-help">行ボックス中心 {Number(textIcon.measurement!.textY.toFixed(2))} px / アイコン中心 {Number(textIcon.measurement!.iconY.toFixed(2))} px</p>
        <p className="property-help">中心差 {Number(textIcon.measurement!.offset.toFixed(2))} px · アイコンを移動します</p>
        <button type="button" className="file-button" onClick={onAlignTextIcon}>行の中心にアイコンを揃える</button>
      </>}
    </div>}
    {selectedCount >= 3 && spacing && <div className="spacing-actions" aria-label="選択要素の間隔">
      <div className="field-label">要素間隔（px）</div>
      {spacing.error ? <p className="property-help">{spacing.error}</p> : (["x", "y"] as const).map((axis) => {
        const intervals = spacing[axis]?.intervals ?? [];
        const uniform = intervals.every(({ distance }) => Math.abs(distance - intervals[0].distance) < 1e-6);
        return <div key={axis} className="spacing-axis">
          <span>{axis === "x" ? "横" : "縦"}</span>
          <span className="spacing-values">{intervals.map(({ distance }) => Number(distance.toFixed(2))).join(" / ")} px</span>
          <button className="file-button" type="button" onClick={() => onDistribute?.(axis, "equal")}>均等</button>
          <label>{axis === "x" ? "横間隔を指定" : "縦間隔を指定"}
            <input key={`${axis}:${intervals.map(({ distance }) => distance).join(":")}`} type="number" min="0" step="any"
              defaultValue={uniform && intervals[0].distance >= 0 ? Number(intervals[0].distance.toFixed(2)) : ""}
              placeholder="px" onKeyDown={blurOnEnter}
              onBlur={(event) => {
                const raw = event.currentTarget.value.trim();
                const value = Number(raw);
                if (raw !== "" && Number.isFinite(value) && value >= 0) onDistribute?.(axis, value);
              }} />
          </label>
        </div>;
      })}
    </div>}
  </Section>;
}

// インスタンスの「組み合わせ」の節。属性ごとに、名前を見出しにした選ぶ欄を並べる。
// 選ぶと定義の無い組み合わせになる値は、選べなくする。
function VariantSelects({ definition, selection, onSelect }: { definition: ComponentDefinition; selection?: Record<string, string>; onSelect(values: Record<string, string>): void }) {
  const current = findVariant(definition.variants, selection)?.values ?? {};
  return <>{(definition.properties ?? []).map((property) => <SelectField<string> key={property.name} label={property.name} className="is-wide-label"
    value={current[property.name] ?? ""} onChange={(value) => onSelect({ [property.name]: value })}
    options={property.values.map((value) => ({ value, label: value, disabled: !findVariant(definition.variants, { ...current, [property.name]: value }) }))} />)}</>;
}

interface VariantInspectorProps {
  component: ComponentDefinition;
  variant: ComponentVariant;
  components: readonly ComponentDefinition[];
  fontFamilies?: readonly string[];
  recentIcons?: readonly string[];
  onUseIcon?(name: string): void;
  onSetOverride(childId: string, patch: InstanceOverride): void;
  /** 差分を外す。paths（差分の属性パス）を省くと、その要素の差分をすべて外す。 */
  onResetOverride(childId: string, paths?: string[]): void;
}

/**
 * アセットで選んだ組み合わせのプロパティ。「差分」の節に定義の要素（ルートを含む）を並べ、
 * 行を押すとインスタンスの上書きと同じ画面でこの組み合わせの差分を編集する。
 */
function VariantInspector({ component, variant, components, fontFamilies, recentIcons, onUseIcon, onSetOverride, onResetOverride }: VariantInspectorProps) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const name = variantLabel(component.properties, variant.values);
  const target = openKey ? overrideTargetOf(component.node, components, openKey) : undefined;
  return <aside className="sidebar inspector" aria-label="プロパティ">
    <div className="properties">
      <div className="inspector-heading">
        <div className="inspector-title">
          <span className="inspector-kind"><Icon name="component" />組み合わせ</span>
          <span className="inspector-note-title">{name}</span>
        </div>
      </div>
      {target ? <SubScreen title={target.label} onBack={() => setOpenKey(null)}
        action={<IconButton icon="reset" label={`${target.label}の差分をすべて戻す`} disabled={!variant.overrides[target.key]} onClick={() => onResetOverride(target.key)} />}>
        <OverrideEditor key={target.key} target={target} override={variant.overrides[target.key]} fontFamilies={fontFamilies} recentIcons={recentIcons} onUseIcon={onUseIcon}
          onSet={(patch) => onSetOverride(target.key, patch)} onReset={(paths) => onResetOverride(target.key, paths)} />
      </SubScreen> : <>
        <Section id="component" title="コンポーネント">
          <div className="link-row"><span>{component.name}</span><Icon name="component" /></div>
        </Section>
        <Section id="variant-overrides" title="差分">
          <InstanceOverrides node={component.node} overrides={variant.overrides} components={components} includeRoot onOpen={setOpenKey} />
        </Section>
      </>}
    </div>
  </aside>;
}

// プロパティは種類によらず、見出し、位置とサイズ、種類ごとの節、見た目の節、効果の順に並べる。種類が持たない節は出さない。
export function Inspector(props: InspectorProps) {
  const { selected, selectedCount = 1, spacingTokens = [], onRename, onGeometry, onRotation, onOpacity, onShadows, onBlur, onMask, onTextContent, onTextStyle,
    onTextMarkRange, onShapeStyle, onFrameStyle, onFrameLayout, onSizeConstraint, onImageStyle, onPath, onDuplicate, onDelete, onReorder,
    onExportFrame, onCopyId, onOpenAnimation, onAddAnimation, isExporting, onCreateComponent, onGoToDefinition, componentName, componentNode, components, onSetOverride, onResetOverride, onDetach } = props;
  // 開いている下位の画面（画像の色調整かパスの点の編集）と、その要素の ID。別の要素を選ぶと閉じる。
  const [subScreen, setSubScreen] = useState<{ id: string; kind: "adjustments" | "points" } | null>(null);
  // 「注記を付ける」で注記の節を開いた要素の ID。本文を書かずに離れると閉じる。
  const [annotating, setAnnotating] = useState<string | null>(null);
  if (!selected && props.editingVariant) {
    return <VariantInspector key={`${props.editingVariant.component.id}:${JSON.stringify(props.editingVariant.variant.values)}`} {...props.editingVariant}
      fontFamilies={props.fontFamilies} recentIcons={props.recentIcons} onUseIcon={props.onUseIcon} />;
  }
  if (!selected) {
    return <aside className="sidebar inspector" aria-label="プロパティ">
      <p className="panel-empty">キャンバス上の要素を選択すると、ここに詳細が表示されます。</p>
    </aside>;
  }
  const node = selected;
  // 内容に合わせる向きは、格納値ではなく解決後の大きさを出す。
  const { shownGeometry: shownSize } = props;
  const shown: Geometry = { x: node.x, y: node.y,
    width: node.widthConstraint.mode === "hug" && shownSize ? shownSize.width : node.width,
    height: node.heightConstraint.mode === "hug" && shownSize ? shownSize.height : node.height };
  const added = nextEffect({ shadows: node.shadows, blur: node.blur });
  const binding: VariableBindings | undefined = props.onBindVariable && props.variables
    ? { variables: props.variables, refs: node.variableRefs, onBind: props.onBindVariable } : undefined;
  return (
    <aside className="sidebar inspector" aria-label="プロパティ">
      <div className="properties">
        <div className="inspector-heading">
          <div className="inspector-title">
            <span className="inspector-kind"><LayerIcon type={node.type} icon={node.type === "icon" ? node.icon : undefined} />{KIND_LABELS[node.type]}</span>
            {node.type === "note" ? <span className="inspector-note-title">{noteLabel(node)}</span> : <>
              <label className="visually-hidden" htmlFor="node-name">名前</label>
              <NameEditor key={`${node.id}:${node.name}`} node={node} onRename={onRename} />
            </>}
          </div>
          <Menu label="要素の操作" align="end" fixedTo={belowAlignedEnd} entries={moreMenuEntries(node, selectedCount, isExporting, {
            rename: () => { const input = window.document.getElementById("node-name") as HTMLInputElement | null; input?.focus(); input?.select(); },
            duplicate: onDuplicate, remove: onDelete, reorder: onReorder, createComponent: onCreateComponent, exportFrame: onExportFrame,
            copyId: () => onCopyId(node.id), toggleVisible: props.onToggleVisible, flip: props.onFlip,
            annotate: props.onAnnotation && (() => {
              const editor = window.document.getElementById(ANNOTATION_EDITOR_ID);
              if (editor) editor.focus();
              else setAnnotating(node.id);
            }),
          })} trigger={(trigger) => <IconButton {...trigger} icon="more" label="要素の操作" />} />
        </div>
        {node.type === "image" && subScreen?.id === node.id && subScreen.kind === "adjustments" ? <ImageAdjustments filters={node.style.filters}
          onChange={(filters) => onImageStyle({ filters })} onBack={() => setSubScreen(null)} />
        : node.type === "instance" && props.overrideKey && componentNode && overrideTargetOf(componentNode, components ?? [], props.overrideKey) ? (() => {
          const key = props.overrideKey!;
          const target = overrideTargetOf(componentNode, components ?? [], key)!;
          return <SubScreen title={target.label} onBack={() => props.onOverrideKey?.(null)}
            action={<IconButton icon="reset" label={`${target.label}の上書きをすべて戻す`} disabled={!node.overrides[key]} onClick={() => onResetOverride(key)} />}>
            <OverrideEditor key={key} target={target} override={node.overrides[key]} fontFamilies={props.fontFamilies} recentIcons={props.recentIcons} onUseIcon={props.onUseIcon}
              onSet={(patch) => onSetOverride(key, patch)} onReset={(keys) => props.onResetOverrideKeys?.(key, keys)} />
          </SubScreen>;
        })()
        : node.type === "path" && subScreen?.id === node.id && subScreen.kind === "points" ? <SubScreen title="点を編集" onBack={() => setSubScreen(null)}>
          <PathPointEditor node={node} onChange={onPath} />
        </SubScreen> : node.type === "note" ? <>
        {/* メモはデザインの要素ではないので、位置とサイズとメモの節だけを出す。高さは本文に合わせる。 */}
        <Section id="geometry" title="位置とサイズ">
          <GeometryEditor key={`${node.id}:${shown.x}:${shown.y}:${shown.width}:${shown.height}`} node={{ ...node, ...shown }} onChange={(geometry) => onGeometry(geometry, shown)} />
        </Section>
        <Section id="note" title="メモ">
          <NoteFields key={`${node.id}:${node.content}`} node={node} onNote={(patch) => props.onNote?.(patch)} />
        </Section>
        </> : <>
        {/* 注記は名前と一緒に読めるよう、見出しの直下に置く。注記のない要素には節を出さない。 */}
        {selectedCount === 1 && props.onAnnotation && (node.annotation !== undefined || annotating === node.id) && <Section id="annotation" title="注記"
          action={{ kind: "remove", label: "注記を外す", onClick: () => { setAnnotating(null); if (node.annotation !== undefined) props.onAnnotation?.(null); } }}>
          <div onBlur={() => setAnnotating(null)}>
            <AnnotationEditor key={`${node.id}:${node.annotation}`} annotation={node.annotation ?? null} autoFocus={node.annotation === undefined}
              onCommit={(annotation) => props.onAnnotation?.(annotation)} />
          </div>
        </Section>}
        {selectedCount > 1 && <SelectionTools selectedCount={selectedCount} onAlign={props.onAlign} textIcon={props.textIcon}
          onAlignTextIcon={props.onAlignTextIcon} spacing={props.spacing} onDistribute={props.onDistribute} />}
        <Section id="geometry" title="位置とサイズ">
          <GeometryEditor key={`${node.id}:${shown.x}:${shown.y}:${shown.width}:${shown.height}`} node={{ ...node, ...shown }} onChange={(geometry) => onGeometry(geometry, shown)} />
          <SizeConstraintEditor key={`${node.id}:${JSON.stringify(node.widthConstraint)}:${JSON.stringify(node.heightConstraint)}`}
            node={node} onChange={(axis, patch) => onSizeConstraint(axis, patch, shownSize)} />
          {props.inAutoLayout && props.onLayoutPositioning && <Checkbox label="絶対位置（並びから外す）" checked={node.layoutPositioning === "absolute"}
            onChange={(checked) => props.onLayoutPositioning?.(checked ? "absolute" : "auto", shownSize)} />}
          <div className="field-pair">
            <Field className="is-wide-label" label="回転" type="number" step="any" value={String(node.rotation)}
              onCommit={(raw) => { const value = Number(raw); if (raw.trim() !== "" && Number.isFinite(value) && value !== node.rotation) onRotation(value); }} />
            <Field className="is-wider-label" label="不透明度" type="number" min="0" max="100" step="any" value={String(node.opacity * 100)}
              onCommit={(raw) => { const value = Number(raw); if (raw.trim() !== "" && value >= 0 && value <= 100 && value / 100 !== node.opacity) onOpacity(value / 100); }} />
          </div>
          {props.onFlip && <div className="field-pair">
            <button type="button" className="flip-toggle" aria-pressed={Boolean(node.flipX)} onClick={() => props.onFlip?.("x")}>
              <Icon name="flipHorizontal" />左右に反転
            </button>
            <button type="button" className="flip-toggle" aria-pressed={Boolean(node.flipY)} onClick={() => props.onFlip?.("y")}>
              <Icon name="flipVertical" />上下に反転
            </button>
          </div>}
        </Section>
        {node.type === "frame" && <Section id="layout" title="自動レイアウト">
          <FrameLayoutEditor key={`${node.id}:${node.layoutMode}:${PADDING_SIDES.map((side) => node.padding[side]).join(",")}:${node.gap}:${node.paddingRef}:${node.gapRef}:${spacingTokens.map((token) => `${token.id}:${token.name}:${token.value}`).join(":")}:${node.alignItems}:${node.justifyContent}`}
            node={node} tokens={spacingTokens} onChange={onFrameLayout} onClipContent={(clipContent) => onFrameStyle({ clipContent })} />
        </Section>}
        {node.type === "frame" && props.themes && props.themes.length > 0 && <Section id="theme" title="テーマ">
          <SelectField<string> label="テーマ" value={node.theme ?? ""} onChange={(value) => props.onFrameTheme?.(value === "" ? null : value)}
            options={[{ value: "", label: `親に従う（${props.inheritedTheme ?? props.themes[0]}）` }, ...props.themes.map((theme) => ({ value: theme, label: theme }))]} />
        </Section>}
        {node.type === "icon" && <Section id="icon" title="アイコン">
          <IconPickerField icon={node.icon} recent={props.recentIcons} onPick={(icon) => { props.onUseIcon?.(icon); props.onIcon?.({ icon }); }} />
          <Field key={`${node.id}:${node.style.strokeWidth}`} className="is-wider-label" label="線の太さ" type="number" min="0" step="any" value={String(node.style.strokeWidth)}
            onCommit={(raw) => { const value = Number(raw); if (raw.trim() !== "" && Number.isFinite(value) && value > 0 && value !== node.style.strokeWidth) props.onIcon?.({ strokeWidth: value }); }} />
        </Section>}
        {node.type === "icon" && <Section id="iconcolor" title="色">
          <ColorField label="色" value={node.style.color} fallback="#272b29" onChange={(color) => props.onIcon?.({ color })} />
        </Section>}
        {node.type === "text" && <Section id="text" title="テキスト">
          <TextAppearance key={node.id} node={node} fontFamilies={props.fontFamilies} onTextContent={onTextContent} onTextStyle={onTextStyle} onTextMarkRange={onTextMarkRange} binding={binding} />
        </Section>}
        {node.type === "text" && <Section id="textcolor" title="文字色">
          <ColorField label="色" value={node.style.color} fallback="#222222" onChange={(color) => onTextStyle({ color })} />
        </Section>}
        {node.type === "image" && <Section id="image" title="画像">
          <ImageStyleEditor node={node} onChange={onImageStyle} onOpenAdjustments={() => setSubScreen({ id: node.id, kind: "adjustments" })} />
        </Section>}
        {(node.type === "rectangle" || node.type === "ellipse") && <Section id="mask" title="マスク">
          <Checkbox label="マスクとして使う" checked={node.isMask} onChange={onMask} />
        </Section>}
        {node.type === "path" && <Section id="path" title="パス">
          <button type="button" className="link-row" onClick={() => setSubScreen({ id: node.id, kind: "points" })}>
            <span>点を編集</span><span className="link-row-note">{node.commands.filter((command) => command.kind !== "close").length} 点</span><Icon name="pen" />
          </button>
          <Segmented<PathFillRule> label="塗りの規則" value={node.fillRule} options={FILL_RULES} onChange={(fillRule) => onPath({ fillRule })} />
        </Section>}
        {node.type === "instance" && <>
          <Section id="component" title="コンポーネント">
            <button type="button" className="link-row" onClick={onGoToDefinition} title="アセットで参照元を表示">
              <span>{componentName ?? "参照元が見つかりません"}</span><Icon name="arrowRight" />
            </button>
            <Button onClick={onDetach}>切り離す</Button>
          </Section>
          {props.componentDefinition?.properties && props.componentDefinition.variants && <Section id="variant" title="組み合わせ">
            <VariantSelects definition={props.componentDefinition} selection={node.variant} onSelect={(values) => props.onSelectVariant?.(values)} />
          </Section>}
          {componentNode && <Section id="overrides" title="上書き">
            <InstanceOverrides node={componentNode} overrides={node.overrides} components={components} onOpen={(key) => props.onOverrideKey?.(key)} />
          </Section>}
          {/* slot ごとに名前を並べ、差し替えているときは戻す、差し替えていないときは「既定」の札を置く。 */}
          {componentNode && definitionSlots(componentNode).length > 0 && <Section id="slots" title="slot">
            <div className="override-rows">
              {definitionSlots(componentNode).map(({ key, name }) => <div key={key} className="slot-state-row">
                <Icon name="slot" />
                <span className="slot-state-name">{name}</span>
                {node.slots?.[key] ? <IconButton icon="reset" label={`${name}を既定の中身に戻す`} onClick={() => props.onResetSlot?.(key)} />
                  : <span className="asset-tag">既定</span>}
              </div>)}
            </div>
          </Section>}
          {componentNode && componentNode.type === "frame" && componentNode.children.length > 0 && <Section id="visibility" title="要素の表示">
            <VisibilityOverrides node={componentNode} overrides={node.overrides} components={components} onSetOverride={onSetOverride}
              onResetVisibility={(childId) => props.onResetOverrideVisibility?.(childId)} />
          </Section>}
        </>}
        {(node.type === "frame" || node.type === "rectangle" || node.type === "ellipse" || node.type === "path") && <AppearanceSections node={node} binding={binding}
          onStyle={node.type === "frame" ? onFrameStyle : onShapeStyle} />}
        {node.type === "image" && <Section id="corners" title="角丸">
          <CornerRadiiEditor key={node.id} radii={node.style.cornerRadii} onChange={(cornerRadii) => onImageStyle({ cornerRadii })} binding={binding} />
        </Section>}
        <Section id="effects" title="効果" action={{ kind: "add", label: "効果を追加", onClick: () => {
          if (added.shadows) onShadows(added.shadows);
          else if (added.blur !== undefined) onBlur(added.blur);
        } }}>
          <EffectsEditor key={node.id} shadows={node.shadows} blur={node.blur} onShadows={onShadows} onBlur={onBlur} />
        </Section>
        <Section id="animations" title="アニメーション" action={{ kind: "add", label: "アニメーションを追加", onClick: onAddAnimation }}>
          <AnimationList animations={node.animations} onOpen={onOpenAnimation} />
        </Section>
        </>}
      </div>
    </aside>
  );
}
