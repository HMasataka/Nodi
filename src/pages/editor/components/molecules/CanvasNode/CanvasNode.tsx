import { canBlurBackdrop } from "@/document/backdrop.ts";
import { fontFeatureSettings } from "@/rendering/fontFeatures.ts";
import { gradientOf } from "@/document/fill.ts";
import { nodeTransform } from "@/document/transform.ts";
import { rubyFontSize } from "@/rendering/ruby.ts";
import { createElement, Fragment, type ReactNode, type SVGProps, useContext, useId, useMemo } from "react";

import { PathControls } from "@/pages/editor/components/molecules/CanvasNode/PathControls.tsx";
import { PressTargetContext } from "@/pages/editor/components/molecules/CanvasNode/pressTarget.ts";
import { RENDER_COLORS } from "@/rendering/colors.ts";
import { TEXT_PADDING } from "@/document/textLayout.ts";
import { verticalUnderlineX } from "@/rendering/verticalLayout.ts";
import { backdropStyle, frameContentsStyle, frameNodeStyle, hiddenSelectionStyle, imageContentStyle, imageNodeStyle, labelFlipStyle, noteNodeStyle, shapeClipPath, shapeNodeStyle, textLineStyle, textMarkLayerStyle, textMarkStyle, textNodeStyle, textStrokeStyle } from "@/pages/editor/canvasStyles";
import { BorderSvg, GradientDefinition, IconSvg, ShapeSvg } from "@/pages/editor/components/molecules/CanvasNode/ShapeSvg.tsx";
import { boxShape, ellipseShape, pathToString, resolveFill, roundedRectPath, vectorShape } from "@/document/shapePath.ts";
import type { CanvasNodeProps, NodeViewProps } from "@/pages/editor/components/molecules/CanvasNode/nodeView.ts";
import { CODE_CORNER_RADIUS, hasMixedFont, strikethroughWidth, textFragmentStyle, type TextLine, textLinesTop, textOutline } from "@/rendering/textLayout.ts";
import type { Color, DocumentNode, EllipseNode, FrameNode, IconNode, ImageNode, NoteNode, PathNode, RectangleNode, SolidOrGradient, TextNode } from "@/document/types";
import { ColorResolverContext, useColorResolver } from "@/pages/editor/colorContext.ts";
import { isMaskable, maskGroups, type MaskNode, maskOutline, maskPath, maskRule, maskText } from "@/document/masks.ts";
import { MirrorContext, mirroredBy } from "@/pages/editor/components/molecules/CanvasNode/mirror.ts";
import { NodeButton, useNodeParts } from "@/pages/editor/components/molecules/CanvasNode/NodeButton.tsx";
import { noteLabel, noteText } from "@/document/notes.ts";
import { visibleFragments, visibleRubies, visibleTextLines, visibleVerticalText } from "@/pages/editor/components/molecules/CanvasNode/visibleTextLines.ts";

function FrameView(props: NodeViewProps<FrameNode>) {
  const { node, interaction } = props;
  // テーマを指定したフレームは、自身と子孫の色参照をそのテーマで解決する。
  const resolve = useColorResolver().withTheme(node.theme);
  const parts = useNodeParts(props, resolve);
  return <div className={`canvas-frame${parts.selected ? " is-selected" : ""}`}
    data-frame-id={node.id} role="group" aria-label={node.name} style={frameNodeStyle(node, parts.shadowFilterId)}
    onPointerDown={(event) => { if (event.target === event.currentTarget) interaction.onNodePointerDown(event, parts.pressTarget); }}
    {...parts.pointerEvents}>
    {parts.shadow}
    <ShapeSvg shape={boxShape(node.width, node.height, node.style, resolve)} gradientId={parts.id} width={node.width} height={node.height} />
    <div className="frame-contents" style={frameContentsStyle(node)}>
      <ColorResolverContext.Provider value={resolve}>
        <MirrorContext.Provider value={parts.mirrored}>
          <PressTargetContext.Provider value={parts.pressTarget}>
            <CanvasNodes nodes={node.children} selectedId={props.selectedId} selectedIds={props.selectedIds} interaction={interaction} zoom={props.zoom} />
          </PressTargetContext.Provider>
        </MirrorContext.Provider>
      </ColorResolverContext.Provider>
    </div>
    <BorderSvg width={node.width} height={node.height} border={node.style.border} resolve={resolve} />
    {parts.grain}
    {parts.handles}
  </div>;
}

/** `gradientId` は、文字の色のグラデーションの定義に付ける、画面の中で重ならない ID。 */
interface TextLayerProps { node: TextNode; resolve: (color: Color) => string; layer: "stroke" | "fill"; gradientId: string }

/** 縁取りがあれば、すべての文字の線の層に塗りの層を重ねる。枠の外は、PNG と同じく線の太さまで描く。 */
function TextLayers({ node, children }: { node: TextNode; children(layer: TextLayerProps["layer"]): ReactNode }) {
  const outline = textOutline(node);
  if (!outline) return children("fill");
  return <span className="canvas-text-layers" style={{ clipPath: `inset(${-outline.width}px)` }}>{children("stroke")}{children("fill")}</span>;
}

/** 文字の色のグラデーションの定義。線の層と、1色の文字では何も出さない。 */
function TextGradient({ node, resolve, layer, gradientId }: TextLayerProps) {
  const color = resolveFill(node.style.color, resolve, node.width, node.height);
  return layer === "fill" && typeof color !== "string" && <GradientDefinition gradient={color} id={gradientId} width={node.width} height={node.height} />;
}

function textPaint({ resolve, gradientId }: TextLayerProps, color: SolidOrGradient): string {
  return gradientOf(color) ? `url(#${gradientId})` : resolve(color as Color);
}

/** SVG の文字の色か線。 */
function glyphPaint(props: TextLayerProps, color: SolidOrGradient): SVGProps<SVGTextElement> {
  const { node, resolve, layer } = props;
  const { stroke } = node.style;
  return layer === "stroke" && stroke ? { fill: "none", stroke: resolve(stroke.color), strokeWidth: stroke.width * 2, strokeLinejoin: "round" } : { fill: textPaint(props, color) };
}

/** 縦書きの文字。PNG と同じ位置に描けるよう、行の箱ではなく、文字ごとの座標で置く。 */
function VerticalTextSvg(props: TextLayerProps) {
  const { node, layer, gradientId } = props;
  const gradient = layer === "fill" ? gradientOf(node.style.color) : null;
  const { glyphs, runs } = useMemo(() => visibleVerticalText(node), [node]);
  const backdrop = layer === (textOutline(node) ? "stroke" : "fill");
  return <svg className="canvas-shape" aria-hidden="true">
    <TextGradient {...props} />
    {runs.map((run, index) => {
      const { fontSize, color, code, underline, strikethrough } = textFragmentStyle(node, run.mark);
      const x = verticalUnderlineX(node, run);
      return <g key={index}>
        {code && backdrop && <rect x={run.center - fontSize / 2} y={run.top} width={fontSize} height={run.length} rx={CODE_CORNER_RADIUS} fill={RENDER_COLORS.codeBackground} />}
        {underline && layer === "fill" && <line x1={x} x2={x} y1={run.top} y2={run.top + run.length} stroke={textPaint(props, color)} />}
        {strikethrough && layer === "fill" && <line x1={run.center} x2={run.center} y1={run.top} y2={run.top + run.length} stroke={textPaint(props, color)} strokeWidth={strikethroughWidth(fontSize)} />}
      </g>;
    })}
    {glyphs.map(({ text, x, y, rotated, mark, ruby }, index) => {
      const { fontFamily, fontWeight, fontSize, color } = textFragmentStyle(node, mark);
      const own = gradient && gradientOf(color) ? `${gradientId}-${index}` : undefined;
      return <Fragment key={index}>
        {/* 文字ごとの移動と回転はグラデーションにも掛かるので、逆に動かした定義を使って枠に合わせる。 */}
        {own && gradient && createElement(`${gradient.type}Gradient`, { id: own, href: `#${gradientId}`, gradientTransform: `${rotated ? "rotate(-90) " : ""}translate(${-x} ${-y})` })}
        <text {...glyphPaint(props, color)} {...(own ? { fill: `url(#${own})` } : {})} transform={`translate(${x} ${y})${rotated ? " rotate(90)" : ""}`}
          style={{ fontFamily, fontWeight, fontSize: ruby ? rubyFontSize(fontSize) : fontSize, ...(rotated && !ruby ? {} : { letterSpacing: 0 }) }}>{text}</text>
      </Fragment>;
    })}
  </svg>;
}

/** グラデーションで塗る横書きの文字。HTML の文字は枠に合わせたグラデーションで塗れないので、PNG と同じ座標に SVG で置く。 */
function GradientTextSvg(props: TextLayerProps & { lines: readonly TextLine[] }) {
  const { node, lines } = props;
  const fragments = useMemo(() => visibleFragments(node, lines), [node, lines]);
  const { letterSpacing } = node.style;
  return <svg className="canvas-shape">
    <TextGradient {...props} />
    {fragments.map(({ text, mark, x, y, ascent, descent, length, spacing = 0 }, index) => {
      const { fontFamily, fontWeight, fontSize, color, code, underline, strikethrough } = textFragmentStyle(node, mark);
      return <g key={index}>
        {code && !textOutline(node) && <rect x={x} y={y - ascent} width={length} height={ascent + descent} rx={CODE_CORNER_RADIUS} fill={RENDER_COLORS.codeBackground} />}
        <text x={x} y={y} xmlSpace="preserve" fill={textPaint(props, color)} style={{ fontFamily, fontWeight, fontSize, letterSpacing: letterSpacing + spacing }}>{text}</text>
        {underline && <line x1={x} x2={x + length} y1={y + 2} y2={y + 2} stroke={textPaint(props, color)} />}
        {strikethrough && <rect x={x} y={y - ascent / 3} width={length} height={strikethroughWidth(fontSize)} fill={textPaint(props, color)} />}
      </g>;
    })}
  </svg>;
}

/** 横書きの文字。button は中身を上下の中央に置くので、PNG と同じ高さから行を並べる枠を中に置く。 */
function HorizontalTextLines(props: TextLayerProps & { lines: readonly TextLine[] }) {
  const { node, resolve, layer, lines } = props;
  const rubies = useMemo(() => visibleRubies(node, lines), [node, lines]);
  const { stroke } = node.style;
  const strokeStyle = layer === "stroke" && stroke ? textStrokeStyle(stroke, resolve) : undefined;
  return <>
    {layer === "fill" && gradientOf(node.style.color) ? <GradientTextSvg {...props} /> : <span className="canvas-text-lines" aria-hidden={layer === "stroke" || undefined} style={{ inset: `${textLinesTop(node, lines)}px ${TEXT_PADDING}px ${TEXT_PADDING}px`, ...strokeStyle }}>{lines.map((line, index) => <span key={index} className="canvas-text-line" style={textLineStyle(node, line)}>
      {line.fragments.map((fragment, part) => {
        const mixed = hasMixedFont(line);
        const spacing = fragment.spacing ? { letterSpacing: `${node.style.letterSpacing + fragment.spacing}px` } : undefined;
        const placement = fragment.ruby ? { position: "relative" as const, left: fragment.shift, marginRight: fragment.after } : undefined;
        if (!fragment.mark && !mixed) return spacing ? <span key={part} style={spacing}>{fragment.text}</span> : fragment.text;
        return <span key={part} style={{ ...textMarkStyle(node, fragment.mark, resolve, mixed), ...spacing, ...placement, ...textMarkLayerStyle(node, layer) }}>{fragment.text}</span>;
      })}
    </span>)}</span>}
    {rubies.length > 0 && <svg className="canvas-shape" aria-hidden={layer === "stroke" || undefined}>
      {rubies.map(({ text, x, y, fontSize, spacing, mark }, index) => {
        const { fontFamily, fontWeight, color } = textFragmentStyle(node, mark);
        return <text key={index} x={x} y={y} {...glyphPaint(props, color)} style={{ fontFamily, fontWeight, fontSize, letterSpacing: spacing }}>{text}</text>;
      })}
    </svg>}
  </>;
}

function TextMaskView(props: NodeViewProps<TextNode>) {
  return <MaskView view={props} node={props.node} parts={useNodeParts(props, useColorResolver())} />;
}

function TextView(props: NodeViewProps<TextNode>) {
  if (props.node.isMask) return <TextMaskView {...props} />;
  return props.node.style.writingMode === "vertical" ? <VerticalTextView {...props} /> : <HorizontalTextView {...props} />;
}

function VerticalTextView(props: NodeViewProps<TextNode>) {
  const { node, interaction } = props;
  const resolve = useColorResolver();
  const parts = useNodeParts(props, resolve);
  return <NodeButton node={node} parts={parts} interaction={interaction} className="canvas-text" style={{ ...textNodeStyle(node, resolve, parts.shadowFilterId), padding: 0 }}>
    <TextLayers node={node}>{(layer) => <VerticalTextSvg key={layer} node={node} resolve={resolve} layer={layer} gradientId={parts.id} />}</TextLayers>
  </NodeButton>;
}

function HorizontalTextView(props: NodeViewProps<TextNode>) {
  const { node, interaction } = props;
  const resolve = useColorResolver();
  const parts = useNodeParts(props, resolve);
  const lines = useMemo(() => visibleTextLines(node), [node]);
  return <NodeButton node={node} parts={parts} interaction={interaction} className="canvas-text" style={textNodeStyle(node, resolve, parts.shadowFilterId)}>
    <TextLayers node={node}>{(layer) => <HorizontalTextLines key={layer} node={node} resolve={resolve} layer={layer} gradientId={parts.id} lines={lines} />}</TextLayers>
  </NodeButton>;
}

function ImageView(props: NodeViewProps<ImageNode>) {
  const { node, interaction } = props;
  const parts = useNodeParts(props, useColorResolver());
  return <NodeButton node={node} parts={parts} interaction={interaction} className="canvas-image" style={imageNodeStyle(node, parts.shadowFilterId)}>
    <svg viewBox={`0 0 ${node.width} ${node.height}`} aria-hidden="true">
      <defs><clipPath id={parts.id}><path d={pathToString(roundedRectPath(0, 0, node.width, node.height, node.style.cornerRadii))} /></clipPath></defs>
      <foreignObject width={node.width} height={node.height} clipPath={`url(#${parts.id})`}>
        <img src={node.source} alt="" draggable={false} style={imageContentStyle(node)} onError={() => interaction.onImageError(node.id)} />
      </foreignObject>
    </svg>
  </NodeButton>;
}

function PathView(props: NodeViewProps<PathNode>) {
  const { node, interaction } = props;
  const resolve = useColorResolver();
  const parts = useNodeParts(props, resolve);
  const controls = props.selectedId === node.id && <PathControls node={node} zoom={props.zoom} interaction={interaction} />;
  if (node.isMask) return <MaskView view={props} node={node} parts={parts}>{controls}</MaskView>;
  return <>
    <NodeButton node={node} parts={parts} interaction={interaction} className="canvas-node" style={shapeNodeStyle(node, parts.shadowFilterId)}>
      <ShapeSvg shape={vectorShape(node, resolve)} gradientId={parts.id} width={node.width} height={node.height} />
    </NodeButton>
    {controls}
  </>;
}

function IconView(props: NodeViewProps<IconNode>) {
  const { node, interaction } = props;
  const resolve = useColorResolver();
  const parts = useNodeParts(props, resolve);
  return <NodeButton node={node} parts={parts} interaction={interaction} className="canvas-node canvas-icon" style={shapeNodeStyle(node, parts.shadowFilterId)}>
    <IconSvg node={node} resolve={resolve} />
  </NodeButton>;
}

// 本文はテキストと同じ折り返しで、余白の内側に描く。
function NoteView(props: NodeViewProps<NoteNode>) {
  const { node, interaction } = props;
  const resolve = useColorResolver();
  const parts = useNodeParts(props, resolve);
  const body = useMemo(() => noteText(node), [node]);
  const lines = useMemo(() => visibleTextLines(body), [body]);
  return <NodeButton node={node} parts={parts} interaction={interaction} className="canvas-node canvas-note" label={noteLabel(node)} style={noteNodeStyle(node, parts.shadowFilterId)}>
    <span className="canvas-text canvas-note-text" aria-hidden="true" style={{ ...textNodeStyle(body, resolve), padding: TEXT_PADDING }}>
      {lines.map((line, index) => <span key={index} className="canvas-text-line" style={textLineStyle(body, line)}>
        {line.fragments.map((fragment) => fragment.text).join("")}
      </span>)}
    </span>
  </NodeButton>;
}

/** 文字の形。切り抜く形と、マスクを選んだときの輪郭に使う。 */
function TextShapes({ node, ...paint }: { node: TextNode } & SVGProps<SVGTextElement>) {
  const { letterSpacing } = node.style;
  const lines = useMemo(() => visibleTextLines(node), [node]);
  const vertical = node.style.writingMode === "vertical";
  const features = { fontFeatureSettings: fontFeatureSettings(node) };
  if (vertical) {
    return visibleVerticalText(node).glyphs.map(({ text, x, y, rotated, mark, ruby }, index) => {
      const { fontFamily, fontWeight, fontSize } = textFragmentStyle(node, mark);
      return <text key={index} {...paint} transform={`translate(${x} ${y})${rotated ? " rotate(90)" : ""}`}
        style={{ ...features, fontFamily, fontWeight, fontSize: ruby ? rubyFontSize(fontSize) : fontSize, letterSpacing: rotated && !ruby ? letterSpacing : 0 }}>{text}</text>;
    });
  }
  return [...visibleFragments(node, lines).map((fragment) => ({ ...fragment, fontSize: textFragmentStyle(node, fragment.mark).fontSize, spacing: letterSpacing + (fragment.spacing ?? 0) })), ...visibleRubies(node, lines)]
    .map(({ text, mark, x, y, fontSize, spacing }, index) => {
      const { fontFamily, fontWeight } = textFragmentStyle(node, mark);
      return <text key={index} {...paint} x={x} y={y} xmlSpace="preserve" style={{ ...features, fontFamily, fontWeight, fontSize, letterSpacing: spacing }}>{text}</text>;
    });
}

/** マスクにした要素。選んでいるときだけ、輪郭を線で示す。 */
function MaskView({ view, node, parts, children }: { view: NodeViewProps<MaskNode>; node: MaskNode; parts: ReturnType<typeof useNodeParts>; children?: ReactNode }) {
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 1 / view.zoom };
  return parts.selected && <>
    <NodeButton node={node} parts={parts} interaction={view.interaction} className="canvas-node canvas-mask" style={shapeNodeStyle(node, parts.shadowFilterId)}>
      <svg className="canvas-shape" aria-hidden="true">{node.type === "text" ? <TextShapes node={node} {...line} /> : <path d={pathToString(maskOutline(node))} {...line} />}</svg>
    </NodeButton>
    {children}
  </>;
}

// 矩形と楕円。
function ShapeView(props: NodeViewProps<RectangleNode | EllipseNode>) {
  const { node, interaction } = props;
  const resolve = useColorResolver();
  const parts = useNodeParts(props, resolve);
  if (node.isMask) return <MaskView view={props} node={node} parts={parts} />;
  const shape = node.type === "rectangle" ? boxShape(node.width, node.height, node.style, resolve) : ellipseShape(node.width, node.height, node.style, resolve);
  return <NodeButton node={node} parts={parts} interaction={interaction} className="canvas-node" style={shapeNodeStyle(node, parts.shadowFilterId)}>
    <ShapeSvg shape={shape} gradientId={parts.id} width={node.width} height={node.height} />
    {node.type === "rectangle" && <BorderSvg width={node.width} height={node.height} border={node.style.border} resolve={resolve} />}
  </NodeButton>;
}

export function CanvasNode(props: CanvasNodeProps) {
  const { node } = props;
  const blursBehind = canBlurBackdrop(node) && node.backdropBlur !== undefined && !(isMaskable(node) && node.isMask);
  return <>
    {blursBehind && <span aria-hidden="true" style={backdropStyle(node)} />}
    <NodeView {...props} />
  </>;
}

function NodeView({ node, selectedId, selectedIds = selectedId ? [selectedId] : [], interaction, zoom = 1 }: CanvasNodeProps) {
  const view = { selectedId, selectedIds, interaction, zoom };
  switch (node.type) {
    case "frame": return <FrameView {...view} node={node} />;
    case "text": return <TextView {...view} node={node} />;
    case "image": return <ImageView {...view} node={node} />;
    case "path": return <PathView {...view} node={node} />;
    case "icon": return <IconView {...view} node={node} />;
    case "note": return <NoteView {...view} node={node} />;
    case "rectangle":
    case "ellipse": return <ShapeView {...view} node={node} />;
    // インスタンスは、描く前に定義の要素に置き換えられている。
    case "instance": return null;
    default: return node satisfies never;
  }
}

// マスクで切り抜いた要素。切り抜く枠の中と外は混ざらないので、混ぜて描く要素があれば1つずつ枠に入れ、枠のほうを混ぜる。
function MaskedNodes({ mask, nodes, ...view }: { mask: MaskNode; nodes: DocumentNode[] } & Omit<CanvasNodeProps, "node">) {
  const id = `mask-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const clipPath = mask.type === "text" ? `url(#${id})` : shapeClipPath(maskPath(mask), maskRule(mask));
  const { a, b, c, d, e, f } = nodeTransform(mask);
  // 文字の形は、枠からはみ出した分を切る。切り抜きの定義は、回転と反転を文字と一緒に受ける。
  const definition = mask.type === "text" && <svg className="canvas-shape" aria-hidden="true"><defs>
    <clipPath id={`${id}-box`}><rect width={mask.width} height={mask.height} /></clipPath>
    <clipPath id={id} transform={`matrix(${a} ${b} ${c} ${d} ${e} ${f})`} clipPath={`url(#${id}-box)`}><TextShapes node={maskText(mask)} /></clipPath>
  </defs></svg>;
  if (!nodes.some((node) => node.blendMode)) return <>{definition}<div className="canvas-mask-group" style={{ clipPath }}>{nodes.map((node) => <CanvasNode key={node.id} {...view} node={node} />)}</div></>;
  return <>{definition}{nodes.map((node) => <div key={node.id} className="canvas-mask-group" style={{ clipPath, mixBlendMode: node.blendMode }}>
    <CanvasNode {...view} node={node} />
  </div>)}</>;
}

export function CanvasNodes({ nodes, selectedId, selectedIds = selectedId ? [selectedId] : [], interaction, zoom = 1 }: { nodes: DocumentNode[] } & Omit<CanvasNodeProps, "node">) {
  const outer = useContext(MirrorContext);
  return <>{maskGroups(nodes).map((group, index) => <Fragment key={group.mask?.id ?? `unmasked-${index}`}>
    {/* マスクを選んでいるときは、切り抜かれた外側も薄く出す。操作は受け付けない複製にする。 */}
    {group.mask && selectedIds.includes(group.mask.id) && <div className="canvas-mask-outside" aria-hidden="true" inert>
      {group.children.map((child) => <CanvasNode key={child.id} node={child} selectedId={null} selectedIds={[]}
        interaction={{ ...interaction, onPathPointPointerDown: undefined }} zoom={zoom} />)}
    </div>}
    {group.mask && <CanvasNode node={group.mask} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} />}
    {group.mask ? <MaskedNodes mask={group.mask} nodes={group.children} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} /> : group.children.map((child) => <CanvasNode key={child.id} node={child} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} />)}
  </Fragment>)}
  {/* 隠した要素を選んでいるときは、格納している位置と大きさに薄い枠と「非表示」の札だけを出す。見えない要素を動かさないよう、つまみは出さず操作も受けない。 */}
  {nodes.filter((node) => !node.visible && selectedIds.includes(node.id)).map((node) =>
    <div key={`hidden-${node.id}`} className="canvas-hidden-selection" aria-hidden="true" style={hiddenSelectionStyle(node)}>
      <span className="canvas-size-label" style={labelFlipStyle(mirroredBy(outer, node))}>非表示</span>
    </div>)}</>;
}
