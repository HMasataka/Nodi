import { createContext, Fragment, type PointerEvent, type ReactNode, useContext, useId, useMemo } from "react";

import { iconShape } from "@/document/iconLibrary.ts";
import { parseHexColor } from "@/rendering/shadowPixels.ts";
import type { PathPointPart } from "@/document/pathEdit.ts";
import { ResizeHandle } from "@/pages/editor/components/atoms/ResizeHandle";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import { TEXT_PADDING } from "@/document/textLayout.ts";
import type { Border, Color, DocumentNode, IconNode, PathNode, Shadow, TextNode } from "@/document/types";
import { borderPaths, boxShape, ellipseShape, pathToString, roundedRectPath, type ShapePaths, vectorShape } from "@/document/shapePath.ts";
import { ColorResolverContext, useColorResolver } from "@/pages/editor/colorContext.ts";
import { frameContentsStyle, frameNodeStyle, hiddenSelectionStyle, imageContentStyle, imageNodeStyle, labelFlipStyle, noteNodeStyle, orientationStyle, shapeNodeStyle, textLineStyle, textMarkStyle, textNodeStyle } from "@/pages/editor/canvasStyles";
import { layoutTextLines, type TextLine } from "@/rendering/textLayout";
import { maskGroups, maskPath } from "@/document/masks.ts";
import { noteLabel, noteText } from "@/document/notes.ts";

import { RESIZE_CORNERS, type ResizeCorner } from "@/pages/editor/geometry";

// 外側のフレームの反転を重ねた向き。中に出す札の文字を読める向きに戻すのに使う。
const MirrorContext = createContext({ x: false, y: false });
function mirroredBy(outer: { x: boolean; y: boolean }, node: DocumentNode) {
  return { x: outer.x !== Boolean(node.flipX), y: outer.y !== Boolean(node.flipY) };
}

// 寸法の札の文言。小数は四捨五入して整数で出す。
export function sizeLabel(width: number, height: number): string {
  return `${Math.round(width)} × ${Math.round(height)}`;
}

let measurementContext: CanvasRenderingContext2D | null = null;

function shapeSvg(shape: ShapePaths, gradientId: string, width: number, height: number) {
  const fill = shape.fillColor;
  const stops = fill && typeof fill !== "string" && fill.stops.map((stop, index) =>
    <stop key={index} offset={stop.position} stopColor={stop.color} />);
  return (
    <svg className="canvas-shape" aria-hidden="true">
      {fill && typeof fill !== "string" && <defs>{fill.type === "linear"
        ? <linearGradient id={gradientId} x1={fill.start.x * width} y1={fill.start.y * height} x2={fill.end.x * width} y2={fill.end.y * height} gradientUnits="userSpaceOnUse">{stops}</linearGradient>
        : <radialGradient id={gradientId} cx={fill.center.x * width} cy={fill.center.y * height}
          r={fill.radius * Math.min(width, height)} gradientUnits="userSpaceOnUse">{stops}</radialGradient>}
      </defs>}
      <path d={pathToString(shape.fill)} fill={typeof fill === "string" ? fill : fill ? `url(#${gradientId})` : "none"} fillRule={shape.fillRule} />
      {shape.stroke && <path d={pathToString(shape.stroke)} fill="none" stroke={shape.strokeColor} strokeWidth={shape.strokeWidth}
        strokeLinecap={shape.strokeCap} strokeLinejoin={shape.strokeJoin} strokeMiterlimit={STROKE_MITER_LIMIT} strokeDasharray={shape.strokeDash?.join(" ")} />}
    </svg>
  );
}

function borderSvg(width: number, height: number, border: Border, resolve: (color: Color) => string) {
  const paths = borderPaths(width, height, border, resolve);
  return paths.length > 0 && <svg className="canvas-shape canvas-border" aria-hidden="true">
    {paths.map((edge) => <path key={edge.side} d={pathToString(edge.commands)} fill={edge.color} />)}
  </svg>;
}

// アイコンは線の端と角を丸めて描く（lucide の SVG と同じ）。塗る部分は線のあとに重ねる。
function iconSvg(node: IconNode, resolve: (color: Color) => string) {
  const shape = iconShape(node);
  if (!shape) return null;
  const color = resolve(node.style.color);
  return <svg className="canvas-shape" aria-hidden="true">
    <path d={pathToString(shape.stroke)} fill="none" stroke={color} strokeWidth={shape.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
    {shape.fill.length > 0 && <path d={pathToString(shape.fill)} fill={color} />}
  </svg>;
}

function hexToRgb(hex: string) {
  const { red, green, blue, alpha } = parseHexColor(hex);
  return { color: `rgb(${red}, ${green}, ${blue})`, opacity: alpha };
}

/**
 * 影の SVG フィルター。PNG 書き出し（shadowPixels.ts）と同じく、外側の影は形を広げ・ずらし・ぼかして要素の下に、
 * 内側の影は反転した形を広げ・ずらし・ぼかしてから形の中に切り抜いて要素の上に重ねる。前の影ほど上。
 */
export function ShadowFilter({ id, shadows, resolve }: { id: string; shadows: readonly Shadow[]; resolve: (color: Color) => string }) {
  const primitives: ReactNode[] = [];
  const results = shadows.map((shadow, index) => {
    const key = `${id}-${index}`;
    const { color, opacity } = hexToRgb(resolve(shadow.color));
    const radius = Math.abs(shadow.spread);
    const operator = shadow.spread > 0 ? "dilate" : "erode";
    const source = shadow.kind === "inner" ? `${key}-inverted` : "SourceAlpha";
    if (shadow.kind === "inner") primitives.push(<feComponentTransfer key={`${key}-i`} in="SourceAlpha" result={source}><feFuncA type="table" tableValues="1 0" /></feComponentTransfer>);
    if (radius > 0) primitives.push(<feMorphology key={`${key}-m`} in={source} operator={operator} radius={radius} result={`${key}-spread`} />);
    primitives.push(<feOffset key={`${key}-o`} in={radius > 0 ? `${key}-spread` : source} dx={shadow.offsetX} dy={shadow.offsetY} result={`${key}-offset`} />);
    primitives.push(<feGaussianBlur key={`${key}-b`} in={`${key}-offset`} stdDeviation={shadow.blur / 2} result={`${key}-blur`} />);
    primitives.push(<feFlood key={`${key}-f`} floodColor={color} floodOpacity={opacity} result={`${key}-flood`} />);
    primitives.push(<feComposite key={`${key}-c`} in={`${key}-flood`} in2={`${key}-blur`} operator="in" result={shadow.kind === "inner" ? `${key}-tinted` : key} />);
    if (shadow.kind === "inner") primitives.push(<feComposite key={`${key}-clip`} in={`${key}-tinted`} in2="SourceAlpha" operator="in" result={key} />);
    return { key, kind: shadow.kind };
  });
  const outers = results.filter((result) => result.kind === "outer").reverse();
  const inners = results.filter((result) => result.kind === "inner").reverse();
  return <svg className="canvas-shadow-filter" width="0" height="0" aria-hidden="true">
    <defs>
      <filter id={id} x="-150%" y="-150%" width="400%" height="400%" colorInterpolationFilters="sRGB">
        {primitives}
        <feMerge>
          {outers.map(({ key }) => <feMergeNode key={key} in={key} />)}
          <feMergeNode in="SourceGraphic" />
          {inners.map(({ key }) => <feMergeNode key={key} in={key} />)}
        </feMerge>
      </filter>
    </defs>
  </svg>;
}

function visibleTextLines(node: TextNode): TextLine[] {
  const content = node.content.replace(/\r\n?/g, "\n");
  const fallback = () => content.split("\n").map((text) => ({ fragments: text ? [{ text, mark: null, width: 0 }] : [], width: 0 }));
  if (typeof document === "undefined") return fallback();
  measurementContext ??= document.createElement("canvas").getContext("2d");
  return measurementContext ? layoutTextLines(measurementContext, node).lines : fallback();
}

export interface NodeInteraction {
  onNodePointerDown(event: PointerEvent<HTMLElement>, node: DocumentNode): void;
  onResizePointerDown(event: PointerEvent<HTMLSpanElement>, node: DocumentNode, corner: ResizeCorner): void;
  onNodePointerMove(event: PointerEvent<HTMLElement>): void;
  onNodePointerUp(pointerId: number): void;
  onImageError(id: string): void;
  onNodeEnter?(id: string): void;
  onNodeLeave?(id: string): void;
  onNodeClick?(id: string): void;
  onPathPointPointerDown?(event: PointerEvent<SVGElement>, node: PathNode, index: number, part: PathPointPart): void;
  onPathPointPointerMove?(event: PointerEvent<SVGElement>): void;
  onPathPointPointerUp?(pointerId: number): void;
  onPathPointPointerCancel?(): void;
  // 選んでいるパスの点。点を選ぶと、その点だけを紫で塗り、その点のハンドルだけを出す。
  selectedPathPoint?: { nodeId: string; index: number } | null;
}

interface CanvasNodeProps {
  node: DocumentNode;
  selectedId: string | null;
  selectedIds?: string[];
  interaction: NodeInteraction;
  zoom?: number;
}

function pathControls(node: PathNode, zoom: number, interaction: NodeInteraction) {
  if (!interaction.onPathPointPointerDown) return null;
  const selected = interaction.selectedPathPoint?.nodeId === node.id ? interaction.selectedPathPoint.index : null;
  const handles: ReactNode[] = [];
  const anchors: ReactNode[] = [];
  let previous: { x: number; y: number; index: number } | null = null;
  node.commands.forEach((command, index) => {
    if (command.kind === "close") return;
    const handler = (part: PathPointPart) => ({
      onPointerDown: (event: PointerEvent<SVGElement>) => interaction.onPathPointPointerDown?.(event, node, index, part),
      onPointerMove: interaction.onPathPointPointerMove,
      onPointerUp: (event: PointerEvent<SVGElement>) => interaction.onPathPointPointerUp?.(event.pointerId),
      onPointerCancel: interaction.onPathPointPointerCancel,
      onLostPointerCapture: interaction.onPathPointPointerCancel,
    });
    const x = command.x * node.width;
    const y = command.y * node.height;
    // ハンドルは細い線の先に 6px の丸を付ける。点を選んでいるときは、その点に付くハンドルだけを出す。
    const bezierHandle = (key: string, part: PathPointPart, from: { x: number; y: number }, to: { x: number; y: number }) =>
      <g key={key} className="path-handle">
        <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} strokeWidth={1 / zoom} />
        <circle data-path-control={key} cx={to.x} cy={to.y} r={3 / zoom} strokeWidth={1 / zoom} {...handler(part)} />
      </g>;
    if (command.kind === "cubic" && previous) {
      if (selected === null || selected === previous.index) {
        handles.push(bezierHandle(`in-${index}`, "in", { x: previous.x * node.width, y: previous.y * node.height },
          { x: command.x1 * node.width, y: command.y1 * node.height }));
      }
      if (selected === null || selected === index) {
        handles.push(bezierHandle(`out-${index}`, "out", { x, y }, { x: command.x2 * node.width, y: command.y2 * node.height }));
      }
    }
    // 点は白地に紫の枠の 8px 角にし、選んだ点だけ紫で塗る。
    anchors.push(<rect key={`anchor-${index}`} className={`path-anchor${selected === index ? " is-selected" : ""}`}
      data-path-control={`anchor-${index}`} x={x - 4 / zoom} y={y - 4 / zoom} width={8 / zoom} height={8 / zoom} strokeWidth={1 / zoom}
      {...handler("anchor")} />);
    previous = { x: command.x, y: command.y, index };
  });
  return <svg className="path-controls" aria-label="パスの点とハンドル" style={{ left: node.x, top: node.y, width: node.width, height: node.height,
    ...orientationStyle(node) }}>
    {handles}
    {anchors}
  </svg>;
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
    {group.mask ? <div className="canvas-mask-group" style={{ clipPath: `path("${pathToString(maskPath(group.mask))}")` }}>
      {group.children.map((child) => <CanvasNode key={child.id} node={child} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} />)}
    </div> : group.children.map((child) => <CanvasNode key={child.id} node={child} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} />)}
  </Fragment>)}
  {/* 隠した要素を選んでいるときは、格納している位置と大きさに薄い枠と「非表示」の札だけを出す。見えない要素を動かさないよう、つまみは出さず操作も受けない。 */}
  {nodes.filter((node) => !node.visible && selectedIds.includes(node.id)).map((node) =>
    <div key={`hidden-${node.id}`} className="canvas-hidden-selection" aria-hidden="true" style={hiddenSelectionStyle(node)}>
      <span className="canvas-size-label" style={labelFlipStyle(mirroredBy(outer, node))}>非表示</span>
    </div>)}</>;
}

export function CanvasNode({ node, selectedId, selectedIds = selectedId ? [selectedId] : [], interaction, zoom = 1 }: CanvasNodeProps) {
  // テーマを指定したフレームは、自身と子孫の色参照をそのテーマで解決する。
  const inherited = useColorResolver();
  const resolve = node.type === "frame" ? inherited.withTheme(node.theme) : inherited;
  const { onNodePointerDown, onResizePointerDown, onNodePointerMove, onNodePointerUp, onImageError } = interaction;
  const lines = useMemo(() => node.type === "text" ? visibleTextLines(node) : node.type === "note" ? visibleTextLines(noteText(node)) : null, [node]);
  const clipId = useId();
  const shadowFilterId = node.shadows.length > 0 ? `shadows-${clipId.replace(/[^a-zA-Z0-9_-]/g, "")}` : undefined;
  const shadowDefs = shadowFilterId && <ShadowFilter id={shadowFilterId} shadows={node.shadows} resolve={resolve} />;
  const outer = useContext(MirrorContext);
  const mirrored = useMemo(() => mirroredBy(outer, node), [outer, node]);
  // 1つだけ選んでいるときに、四隅のつまみと寸法の札を出す。
  const handle = selectedId === node.id && selectedIds.length === 1 && <>
    {RESIZE_CORNERS.map((corner) => <ResizeHandle key={`${corner.x}${corner.y}`} corner={corner}
      onPointerDown={(event) => onResizePointerDown(event, node, corner)} />)}
    <span className="canvas-size-label" aria-hidden="true" style={labelFlipStyle(mirrored)}>{sizeLabel(node.width, node.height)}</span>
  </>;
  const pointerEvents = {
    onPointerMove: onNodePointerMove,
    onPointerUp: (event: PointerEvent<HTMLElement>) => onNodePointerUp(event.pointerId),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => onNodePointerUp(event.pointerId),
    onLostPointerCapture: (event: PointerEvent<HTMLElement>) => onNodePointerUp(event.pointerId),
    onPointerEnter: interaction.onNodeEnter ? () => interaction.onNodeEnter?.(node.id) : undefined,
    onPointerLeave: interaction.onNodeLeave ? () => interaction.onNodeLeave?.(node.id) : undefined,
    onClick: interaction.onNodeClick ? (event: { stopPropagation(): void }) => { event.stopPropagation(); interaction.onNodeClick?.(node.id); } : undefined,
  };

  if (node.type === "frame") return (
    <div className={`canvas-frame${selectedIds.includes(node.id) ? " is-selected" : ""}`}
      data-frame-id={node.id} role="group" aria-label={node.name} style={frameNodeStyle(node, shadowFilterId)}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onNodePointerDown(event, node); }}
      {...pointerEvents}>
      {shadowDefs}
       {shapeSvg(boxShape(node.width, node.height, node.style, resolve), clipId, node.width, node.height)}
      <div className="frame-contents" style={frameContentsStyle(node)}>
        <ColorResolverContext.Provider value={resolve}>
          <MirrorContext.Provider value={mirrored}>
            <CanvasNodes nodes={node.children} selectedId={selectedId} selectedIds={selectedIds} interaction={interaction} zoom={zoom} />
          </MirrorContext.Provider>
        </ColorResolverContext.Provider>
      </div>
      {borderSvg(node.width, node.height, node.style.border, resolve)}
      {handle}
    </div>
  );
  if (node.type === "text") return (
    <button type="button" className={`canvas-text${selectedIds.includes(node.id) ? " is-selected" : ""}`}
      aria-label={node.name} aria-pressed={selectedIds.includes(node.id)}
      style={{ ...textNodeStyle(node, resolve, shadowFilterId), padding: TEXT_PADDING }}
      onPointerDown={(event) => onNodePointerDown(event, node)} {...pointerEvents}>
      {shadowDefs}
      {lines?.map((line, index) => <span key={index} className="canvas-text-line"
        style={textLineStyle(node)}>
        {line.fragments.map((fragment, part) => {
          if (!fragment.mark) return fragment.text;
          return <span key={part} style={textMarkStyle(node, fragment.mark, resolve)}>{fragment.text}</span>;
        })}
      </span>)}
      {handle}
    </button>
  );
  if (node.type === "image") return (
    <button type="button" className={`canvas-image${selectedIds.includes(node.id) ? " is-selected" : ""}`}
      aria-label={node.name} aria-pressed={selectedIds.includes(node.id)} style={imageNodeStyle(node, shadowFilterId)}
      onPointerDown={(event) => onNodePointerDown(event, node)} {...pointerEvents}>
      {shadowDefs}
      <svg viewBox={`0 0 ${node.width} ${node.height}`} aria-hidden="true">
        <defs><clipPath id={clipId}><path d={pathToString(roundedRectPath(0, 0, node.width, node.height, node.style.cornerRadii))} /></clipPath></defs>
        <foreignObject width={node.width} height={node.height} clipPath={`url(#${clipId})`}>
          <img src={node.source} alt="" draggable={false} style={imageContentStyle(node)} onError={() => onImageError(node.id)} />
        </foreignObject>
      </svg>
      {handle}
    </button>
  );
  if (node.type === "path") return <Fragment>
    <button type="button" className={`canvas-node${selectedIds.includes(node.id) ? " is-selected" : ""}`}
      aria-label={node.name} aria-pressed={selectedIds.includes(node.id)} style={shapeNodeStyle(node, shadowFilterId)}
      onPointerDown={(event) => onNodePointerDown(event, node)} {...pointerEvents}>
      {shadowDefs}
      {shapeSvg(vectorShape(node, resolve), clipId, node.width, node.height)}
      {handle}
    </button>
    {selectedId === node.id && pathControls(node, zoom, interaction)}
  </Fragment>;
  if (node.type === "icon") return (
    <button type="button" className={`canvas-node canvas-icon${selectedIds.includes(node.id) ? " is-selected" : ""}`}
      aria-label={node.name} aria-pressed={selectedIds.includes(node.id)} style={shapeNodeStyle(node, shadowFilterId)}
      onPointerDown={(event) => onNodePointerDown(event, node)} {...pointerEvents}>
      {shadowDefs}
      {iconSvg(node, resolve)}
      {handle}
    </button>
  );
  if (node.type === "note") {
    // 本文はテキストと同じ折り返しで、余白の内側に描く。
    const body = noteText(node);
    return (
      <button type="button" className={`canvas-node canvas-note${selectedIds.includes(node.id) ? " is-selected" : ""}`}
        aria-label={noteLabel(node)} aria-pressed={selectedIds.includes(node.id)} style={noteNodeStyle(node, shadowFilterId)}
        onPointerDown={(event) => onNodePointerDown(event, node)} {...pointerEvents}>
        {shadowDefs}
        <span className="canvas-text canvas-note-text" aria-hidden="true" style={{ ...textNodeStyle(body, resolve), padding: TEXT_PADDING }}>
          {lines?.map((line, index) => <span key={index} className="canvas-text-line" style={textLineStyle(body)}>
            {line.fragments.map((fragment) => fragment.text).join("")}
          </span>)}
        </span>
        {handle}
      </button>
    );
  }
  if (node.type === "instance") return null;
  if (node.isMask && !selectedIds.includes(node.id)) return null;
  return (
    <button type="button"
      className={`canvas-node${node.isMask ? " canvas-mask is-selected" : selectedIds.includes(node.id) ? " is-selected" : ""}`}
      aria-label={node.name} aria-pressed={selectedIds.includes(node.id)}
      style={shapeNodeStyle(node, shadowFilterId)}
      onPointerDown={(event) => onNodePointerDown(event, node)} {...pointerEvents}>
      {shadowDefs}
      {node.isMask
        ? <svg className="canvas-shape" aria-hidden="true"><path d={pathToString(node.type === "rectangle"
          ? boxShape(node.width, node.height, node.style, resolve).fill : ellipseShape(node.width, node.height, node.style, resolve).fill)}
          fill="none" stroke="currentColor" strokeWidth={1 / zoom} /></svg>
        : shapeSvg(node.type === "rectangle" ? boxShape(node.width, node.height, node.style, resolve) : ellipseShape(node.width, node.height, node.style, resolve), clipId, node.width, node.height)}
      {node.type === "rectangle" && !node.isMask && borderSvg(node.width, node.height, node.style.border, resolve)}
      {handle}
    </button>
  );
}
