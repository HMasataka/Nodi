import { isMaskable } from "@/document/masks.ts";
import { type RefObject, useRef, useState } from "react";

import { AnimationsSection } from "@/pages/editor/components/organisms/Inspector/AnimationsSection.tsx";
import { AnnotationSection } from "@/pages/editor/components/organisms/Inspector/AnnotationSection.tsx";
import { AppearanceSections } from "@/pages/editor/components/organisms/Inspector/AppearanceSections.tsx";
import { Checkbox } from "@/pages/editor/components/atoms/Checkbox";
import { EffectsSection } from "@/pages/editor/components/organisms/Inspector/EffectsSection.tsx";
import { FrameSections } from "@/pages/editor/components/organisms/Inspector/FrameSections.tsx";
import { GeometrySection } from "@/pages/editor/components/organisms/Inspector/GeometrySection.tsx";
import { IconSections } from "@/pages/editor/components/organisms/Inspector/IconSections.tsx";
import { ImageAdjustments } from "@/pages/editor/components/molecules/ImageStyleEditor";
import { ImageSections } from "@/pages/editor/components/organisms/Inspector/ImageSections.tsx";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { InstanceSections } from "@/pages/editor/components/organisms/Inspector/InstanceSections.tsx";
import { InteractionsSection } from "@/pages/editor/components/organisms/Inspector/InteractionsSection.tsx";
import { NoteSections } from "@/pages/editor/components/organisms/Inspector/NoteSections.tsx";
import { PathPointEditor } from "@/pages/editor/components/molecules/PathPointEditor";
import { PathSection } from "@/pages/editor/components/organisms/Inspector/PathSection.tsx";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { SelectionTools } from "@/pages/editor/components/organisms/Inspector/SelectionTools.tsx";
import { SubScreen } from "@/pages/editor/components/molecules/SubScreen";
import { TextSections } from "@/pages/editor/components/organisms/Inspector/TextSections.tsx";
import { valueAt } from "@/document/overrides.ts";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";
import { VariantInspector } from "@/pages/editor/components/organisms/Inspector/VariantInspector.tsx";
import type { DocumentNode, Geometry } from "@/document/types";
import { ElementHeading, OverrideHeading } from "@/pages/editor/components/organisms/Inspector/InspectorHeading.tsx";
import { type OverrideScope, OverrideScopeContext } from "@/pages/editor/components/atoms/Overridable";

type SubScreenKind = "adjustments" | "points";

/** 要素の欄に出す値と、開いている画面の操作。 */
interface ElementView {
  node: DocumentNode;
  /** 欄に出す位置と大きさ。 */
  shown: Geometry;
  /** 解決後の大きさ。上書きの状態では渡さない。 */
  shownSize?: Geometry;
  binding?: VariableBindings;
  /** 注記の節を開いているか。注記があるときと上書きの状態では、開いていなくても出す。 */
  annotating: boolean;
  annotationRef: RefObject<HTMLTextAreaElement | null>;
  onCloseAnnotation(): void;
  onOpenSubScreen(kind: SubScreenKind): void;
}

// 種類ごとの節。
function KindSections({ node, binding, onOpenSubScreen, ...props }: InspectorProps & Pick<ElementView, "node" | "binding" | "onOpenSubScreen">) {
  const mask = isMaskable(node) && !props.override && <Section id="mask" title="マスク">
    <Checkbox label="マスクとして使う" checked={node.isMask ?? false} onChange={props.onMask} />
  </Section>;
  switch (node.type) {
    case "frame": return <>
      <FrameSections {...props} node={node} />
      <AppearanceSections node={node} binding={binding} onStyle={props.onFrameStyle} />
    </>;
    case "text": return <>
      {mask}
      <TextSections {...props} node={node} binding={binding} />
    </>;
    case "icon": return <IconSections {...props} node={node} />;
    case "image": return <ImageSections {...props} node={node} binding={binding} onOpenAdjustments={() => onOpenSubScreen("adjustments")} />;
    case "rectangle":
    case "ellipse": return <>
      {mask}
      <AppearanceSections node={node} binding={binding} onStyle={props.onShapeStyle} />
    </>;
    case "path": return <>
      {mask}
      <PathSection node={node} onPath={props.onPath} onOpenPoints={() => onOpenSubScreen("points")} />
      <AppearanceSections node={node} binding={binding} onStyle={props.onShapeStyle} />
    </>;
    case "instance": return props.override ? null : <InstanceSections {...props} node={node} />;
    case "note": return null;
    default: return node satisfies never;
  }
}

// プロパティは種類によらず、位置とサイズ、種類ごとの節、見た目の節、効果の順に並べる。種類が持たない節は出さない。
function ElementSections({ node, shown, shownSize, binding, annotating, annotationRef, onCloseAnnotation, onOpenSubScreen, ...props }: InspectorProps & ElementView) {
  const { selectedCount = 1, onAnnotation } = props;
  const editing = props.override !== undefined;
  // 注記のない要素には節を出さない。上書きの状態では、定義の注記を上書きできるよう常に出す。
  const annotationShown = editing || node.annotation !== undefined || annotating;
  return <>
    {selectedCount === 1 && onAnnotation && annotationShown && <AnnotationSection node={node} editing={editing} editorRef={annotationRef} onAnnotation={onAnnotation} onClose={onCloseAnnotation} />}
    {!editing && selectedCount > 1 && <SelectionTools {...props} selectedCount={selectedCount} />}
    <GeometrySection {...props} pinnable={props.pinnable && !editing} node={node} shown={shown} shownSize={shownSize} inAutoLayout={props.override ? props.override.inAutoLayout : props.inAutoLayout} />
    <KindSections {...props} node={node} binding={binding} onOpenSubScreen={onOpenSubScreen} />
    <EffectsSection {...props} node={node} />
    <AnimationsSection {...props} node={node} editing={editing} />
    {selectedCount === 1 && props.onInteractions && <InteractionsSection {...props} node={node} editing={editing} onInteractions={props.onInteractions} />}
  </>;
}

// 見出しの下。下位の画面を開いていればそれだけを出し、閉じていれば節を並べる。
function InspectorBody({ subScreen, onCloseSubScreen, ...props }: InspectorProps & ElementView & { subScreen: SubScreenKind | null; onCloseSubScreen(): void }) {
  const { node } = props;
  if (node.type === "image" && subScreen === "adjustments") {
    return <ImageAdjustments filters={node.style.filters} onChange={(filters) => props.onImageStyle({ filters })}
      onPreview={(filters) => props.onImageStylePreview({ filters })} onPreviewEnd={props.onPreviewEnd} onBack={onCloseSubScreen} />;
  }
  if (node.type === "path" && subScreen === "points") {
    return <SubScreen title="点を編集" onBack={onCloseSubScreen}><PathPointEditor node={node} onChange={props.onPath} /></SubScreen>;
  }
  if (node.type === "note") return <NoteSections {...props} node={node} />;
  return <ElementSections {...props} />;
}

// インスタンスの中の要素の上書きも、見出しだけを上書きの見出しに替え、同じ節と並びで編集する。上書きできない属性（マスク）の節は出さない。
export function Inspector(props: InspectorProps) {
  const { selected, selectedCount = 1, override: editing, editingVariant } = props;
  // 開いている下位の画面（画像の色調整かパスの点の編集）と、その要素の ID。別の要素を選んでいる間は出さない。
  const [subScreen, setSubScreen] = useState<{ id: string; kind: SubScreenKind } | null>(null);
  // 「注記を付ける」で注記の節を開いた要素の ID。本文を書かずに離れると閉じる。
  const [annotating, setAnnotating] = useState<string | null>(null);
  const annotationRef = useRef<HTMLTextAreaElement>(null);
  if (!selected && editingVariant) {
    return <VariantInspector key={`${editingVariant.component.id}:${JSON.stringify(editingVariant.variant.values)}`} {...editingVariant}
      renderOverride={(override) => <Inspector {...props} {...override} editingVariant={undefined} />} />;
  }
  if (!selected) {
    return <aside className="sidebar inspector" aria-label="プロパティ">
      <p className="panel-empty">キャンバス上の要素を選択すると、ここに詳細が表示されます。</p>
    </aside>;
  }
  const node = editing?.node ?? selected;
  const scope: OverrideScope | null = editing ? {
    overriddenAmong: (paths) => paths.filter((path) => valueAt(editing.override, path) !== undefined),
    reset: editing.onReset,
  } : null;
  // 内容に合わせる向きは、格納値ではなく解決後の大きさを出す。上書きの状態では定義の値を出す。
  const shownSize = editing ? undefined : props.shownGeometry;
  const shown: Geometry = { x: node.x, y: node.y,
    width: node.widthConstraint.mode === "hug" && shownSize ? shownSize.width : node.width,
    height: node.heightConstraint.mode === "hug" && shownSize ? shownSize.height : node.height };
  const binding: VariableBindings | undefined = props.onBindVariable && props.variables
    ? { variables: props.variables, refs: node.variableRefs, onBind: props.onBindVariable } : undefined;
  return <aside className="sidebar inspector" aria-label="プロパティ">
    <OverrideScopeContext.Provider value={scope}>
    {/* 欄の入力や開閉の状態は要素ごとに持つ。要素が同じ間は、値が変わっても作り直さない（作り直すとフォーカスが消える）。 */}
    <div key={node.id} className="properties">
      {editing ? <OverrideHeading node={node} editing={editing} /> : <ElementHeading {...props} node={node} selectedCount={selectedCount} onAnnotate={() => {
        if (annotationRef.current) annotationRef.current.focus();
        else setAnnotating(node.id);
      }} />}
      <InspectorBody {...props} node={node} shown={shown} shownSize={shownSize} binding={binding} onCreateTextStyle={editing ? undefined : props.onCreateTextStyle} annotating={annotating === node.id} annotationRef={annotationRef} onCloseAnnotation={() => setAnnotating(null)}
        subScreen={subScreen?.id === node.id ? subScreen.kind : null} onOpenSubScreen={(kind) => setSubScreen({ id: node.id, kind })} onCloseSubScreen={() => setSubScreen(null)} />
    </div>
    </OverrideScopeContext.Provider>
  </aside>;
}
