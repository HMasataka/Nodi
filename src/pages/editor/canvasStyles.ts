import type { BackdropNode } from "@/document/backdrop.ts";
import type { CSSProperties } from "react";
import { fontFeatureSettings } from "@/rendering/fontFeatures.ts";
import { lineAlign } from "@/rendering/justify.ts";
import { solidColor } from "@/document/fill.ts";

import type { CanvasCamera } from "@/pages/editor/camera.ts";
import { imageObjectPosition } from "@/document/imagePlacement.ts";
import type { Point } from "@/pages/editor/geometry.ts";
import { RENDER_COLORS } from "@/rendering/colors.ts";
import { resolvedTextFont } from "@/document/textFonts.ts";
import type { SnapGuide } from "@/pages/editor/snapping.ts";
import { type BorderEdge, type Color, type CornerRadii, type EllipseNode, type FrameNode, type Geometry, type IconNode, type ImageNode, type NodeGeometry, NOTE_STYLE, type NoteNode, type PathFillRule, type PathNode, type RectangleNode, type TextMark, type TextNode } from "@/document/types.ts";
import { CODE_CORNER_RADIUS, hasMixedFont, textFragmentStyle, type TextLine, textLineFont, textLineHeight, textOutline } from "@/rendering/textLayout.ts";
import { cssImageFilter, hasImageFilters } from "@/document/imageFilters.ts";
import { hasBlendedChild, maskOutline, maskRule } from "@/document/masks.ts";
import { normalizeRadii, type PathCommand, pathToString } from "@/document/shapePath.ts";
import { type Orientation, type Transform, transformPoint } from "@/document/transform.ts";

const CANVAS_GRID_SIZE = 24;

export function canvasSurfaceStyle(camera: CanvasCamera): CSSProperties {
  return {
    backgroundSize: `${CANVAS_GRID_SIZE * camera.zoom}px ${CANVAS_GRID_SIZE * camera.zoom}px`,
    backgroundPosition: `${-camera.scrollLeft - 1}px ${-camera.scrollTop - 1}px`,
  };
}

export function canvasWorldStyle(camera: CanvasCamera): CSSProperties {
  return { transform: `translate(${-camera.scrollLeft}px, ${-camera.scrollTop}px) scale(${camera.zoom})`, "--canvas-zoom": camera.zoom } as CSSProperties;
}

export function selectionPreviewStyle(selection: { start: Point; end: Point }): CSSProperties {
  return {
    left: Math.min(selection.start.x, selection.end.x),
    top: Math.min(selection.start.y, selection.end.y),
    width: Math.abs(selection.end.x - selection.start.x),
    height: Math.abs(selection.end.y - selection.start.y),
  };
}

export function drawPreviewStyle(preview: Geometry, parent: Point | Transform): CSSProperties {
  if ("a" in parent) {
    const position = transformPoint(parent, { x: preview.x, y: preview.y });
    return { left: position.x, top: position.y, width: preview.width, height: preview.height,
      transform: `matrix(${parent.a}, ${parent.b}, ${parent.c}, ${parent.d}, 0, 0)`, transformOrigin: "top left" };
  }
  return {
    left: preview.x + parent.x,
    top: preview.y + parent.y,
    width: preview.width,
    height: preview.height,
  };
}

export function guideStyle(guide: SnapGuide): CSSProperties {
  return guide.orientation === "vertical"
    ? { left: guide.position, top: guide.from, height: guide.to - guide.from }
    : { top: guide.position, left: guide.from, width: guide.to - guide.from };
}

// 間隔の札の線。垂直のガイドなら上下、水平のガイドなら左右に、隙間の始めから終わりまで引く。
export function distanceStyle(guide: SnapGuide): CSSProperties {
  if (!guide.distance) return {};
  const { from, to, at } = guide.distance;
  return guide.orientation === "vertical"
    ? { left: at, top: from, height: to - from }
    : { top: at, left: from, width: to - from };
}

/**
 * 回転・傾斜・反転の CSS。nodeTransform と同じ順で、中心を軸に掛ける（transform は右から順に掛かる）。
 * どれもないときは transform を持たない。
 */
export function orientationStyle(node: Orientation): CSSProperties {
  const parts = [
    ...(node.rotation === 0 ? [] : [`rotate(${node.rotation}deg)`]),
    ...(node.skewX ? [`skewX(${node.skewX}deg)`] : []),
    ...(node.skewY ? [`skewY(${node.skewY}deg)`] : []),
    ...(node.flipX || node.flipY ? [`scale(${node.flipX ? -1 : 1}, ${node.flipY ? -1 : 1})`] : []),
  ];
  return parts.length === 0 ? {} : { transform: parts.join(" "), transformOrigin: "center center" };
}

/**
 * 反転した要素の中に出す札（寸法・「非表示」）の文字を、読める向きに戻す変数。
 * `mirrored` は外側の要素の反転をすべて重ねた向き（両方で裏返すと元に戻る）。
 */
export function labelFlipStyle(mirrored: { x: boolean; y: boolean }): CSSProperties {
  return {
    ...(mirrored.x ? { "--canvas-label-flip-x": -1 } : {}),
    ...(mirrored.y ? { "--canvas-label-flip-y": -1 } : {}),
  } as CSSProperties;
}

// 影は SVG のフィルター（CanvasNode の ShadowFilter、ID は `shadowFilterId`）で描く。全体のぼかしのあとに掛ける（PNG と同じ順）。
function nodeBoxStyle(node: NodeGeometry, shadowFilterId?: string): CSSProperties {
  const shadows = node.shadows.length > 0 && shadowFilterId !== undefined;
  return { left: node.x, top: node.y, width: node.width, height: node.height,
    ...(node.opacity === 1 ? {} : { opacity: node.opacity }),
    ...(node.blendMode ? { mixBlendMode: node.blendMode } : {}),
    ...(node.blur > 0 || shadows ? { filter: [
      ...(node.blur > 0 ? [`blur(${node.blur}px)`] : []),
      ...(shadows ? [`url(#${shadowFilterId})`] : []),
    ].join(" ") } : {}),
    ...orientationStyle(node) };
}

/** 背景をぼかす層。要素の直前に置く。要素自身に付けると、要素の影・ぼかし・描画モードに背景を切られるため。 */
export function backdropStyle(node: BackdropNode): CSSProperties {
  const filter = `blur(${node.backdropBlur ?? 0}px)`;
  return { position: "absolute", left: node.x, top: node.y, width: node.width, height: node.height, pointerEvents: "none",
    ...(node.opacity === 1 ? {} : { opacity: node.opacity }),
    ...orientationStyle(node), backdropFilter: filter, WebkitBackdropFilter: filter, clipPath: shapeClipPath(maskOutline(node), maskRule(node)) };
}

export function shapeClipPath(commands: PathCommand[], rule: PathFillRule): string {
  return `path(${rule === "evenodd" ? "evenodd, " : ""}"${pathToString(commands)}")`;
}

export function frameNodeStyle(node: FrameNode, shadowFilterId?: string): CSSProperties {
  // 中の要素が、フレームの外に描いたものと混ざらないようにする。
  return { ...nodeBoxStyle(node, shadowFilterId), ...(hasBlendedChild(node) ? { isolation: "isolate" as const } : {}), borderRadius: cornerRadiiCss(normalizeRadii(node.style.cornerRadii, node.width, node.height)) };
}

export function frameContentsStyle(node: FrameNode): CSSProperties {
  return { overflow: node.clipContent ? "hidden" : "visible", borderRadius: "inherit" };
}

export function textNodeStyle(node: TextNode, resolve: (color: Color) => string, shadowFilterId?: string): CSSProperties {
  const features = fontFeatureSettings(node);
  return {
    ...nodeBoxStyle(node, shadowFilterId),
    ...(textOutline(node) ? { overflow: "visible" } : {}),
    fontSize: node.style.fontSize,
    color: resolve(solidColor(node.style.color)),
    textAlign: lineAlign(node),
    lineHeight: node.style.lineHeight,
    letterSpacing: `${node.style.letterSpacing}px`,
    ...(features ? { fontFeatureSettings: features } : {}),
    ...resolvedTextFont(node.style),
  };
}

/** 隠した要素の選択枠の位置。回転と反転も要素と同じにする。 */
export function hiddenSelectionStyle(node: NodeGeometry): CSSProperties {
  return { left: node.x, top: node.y, width: node.width, height: node.height, ...orientationStyle(node) };
}

/** メモの札。見た目は固定で、PNG 書き出しと同じ値を使う。 */
export function noteNodeStyle(node: NoteNode, shadowFilterId?: string): CSSProperties {
  return { ...nodeBoxStyle(node, shadowFilterId), background: NOTE_STYLE.background, borderRadius: NOTE_STYLE.cornerRadius };
}

export function textLineStyle(node: TextNode, line: Pick<TextLine, "fragments" | "rubySpace">): CSSProperties {
  const height = textLineHeight(node, line) - (line.rubySpace ?? 0);
  const space = line.rubySpace ? { marginTop: line.rubySpace } : {};
  if (!hasMixedFont(line)) return { height, ...space };
  const { fontFamily, fontWeight, fontSize } = textLineFont(node, line);
  return { height, ...space, fontFamily, fontWeight, fontSize };
}

/** 縁取りのある文字では、背景は線より後ろの層に、下線と取り消し線は塗りの層にだけ描く。 */
export function textMarkLayerStyle(node: TextNode, layer: "stroke" | "fill"): CSSProperties {
  if (!textOutline(node)) return {};
  return layer === "stroke" ? { textDecorationLine: undefined } : { backgroundColor: undefined };
}

/** 縁取りの線の層。線の半分は塗りの下に隠れるので、外側に見える太さの2倍で描く。角の形は PNG と同じにする。 */
export function textStrokeStyle({ color, width }: BorderEdge, resolve: (color: Color) => string): CSSProperties {
  return { WebkitTextStroke: `${width * 2}px ${resolve(color)}`, WebkitTextFillColor: "transparent", strokeLinejoin: "round" };
}

/** 装飾した文字の見た目。`mixed` は、文字サイズか書体を変えた文字がある行のとき。 */
export function textMarkStyle(node: TextNode, mark: TextMark | null, resolve: (color: Color) => string, mixed = false): CSSProperties {
  const appearance = textFragmentStyle(node, mark);
  const decorations = [...(appearance.underline ? ["underline"] : []), ...(appearance.strikethrough ? ["line-through"] : [])];
  return {
    // 行の高さとベースラインは行の書体だけで決め、文字ごとの行の高さで広げない。
    ...(mixed ? { fontSize: appearance.fontSize, lineHeight: 0 } : {}),
    fontFamily: appearance.fontFamily,
    fontWeight: appearance.fontWeight,
    color: resolve(solidColor(appearance.color)),
    textDecorationLine: decorations.join(" ") || undefined,
    // 書き出しの下線は g や y の下端でも途切れないので、編集画面でも途切れさせない。
    ...(appearance.underline ? { textDecorationSkipInk: "none" } : {}),
    backgroundColor: appearance.code ? RENDER_COLORS.codeBackground : undefined,
    borderRadius: appearance.code ? CODE_CORNER_RADIUS : undefined,
  };
}

export function shapeNodeStyle(node: RectangleNode | EllipseNode | PathNode | IconNode | TextNode, shadowFilterId?: string): CSSProperties {
  return nodeBoxStyle(node, shadowFilterId);
}

function cornerRadiiCss(radii: CornerRadii): string {
  return `${radii.topLeft}px ${radii.topRight}px ${radii.bottomRight}px ${radii.bottomLeft}px`;
}

const imageRadii = (node: ImageNode) => cornerRadiiCss(normalizeRadii(node.style.cornerRadii, node.width, node.height));

export function imageNodeStyle(node: ImageNode, shadowFilterId?: string): CSSProperties {
  return { ...nodeBoxStyle(node, shadowFilterId), borderRadius: imageRadii(node) };
}

export function imageContentStyle(node: ImageNode): CSSProperties {
  return { objectFit: node.style.fit, objectPosition: imageObjectPosition(node.style),
    // WebKit は、filter を付けた画像を外側の SVG の clipPath で切り抜かないので、画像そのものも切り抜く。
    ...(hasImageFilters(node.style.filters) ? { filter: cssImageFilter(node.style.filters), clipPath: `inset(0 round ${imageRadii(node)})` } : {}) };
}
