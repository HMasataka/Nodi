import type { CSSProperties } from "react";
import { fillPaints } from "@/document/fill.ts";

import { CanvasNode } from "@/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { CopyContext } from "@/pages/editor/components/molecules/CanvasNode/mirror.ts";
import type { NodeInteraction } from "@/pages/editor/components/molecules/CanvasNode/nodeView.ts";
import { parseHexColor } from "@/rendering/shadowPixels.ts";
import type { Color, DocumentNode, Paint } from "@/document/types.ts";
import { GRAIN_TILE_SIZE, grainImageUrl, type GrainTone } from "@/rendering/grain.ts";

/** 形を写すための余白。模様の起点がずれないよう、繰り返しの幅にそろえる。shortcut: 要素の外へこれ以上はみ出した子には粒が付かない。必要になったら、子の範囲から決める。 */
const REACH = GRAIN_TILE_SIZE;
const ignore = () => {};
/** 写しは押せないので、操作は何もしない。 */
const INERT: NodeInteraction = { onNodePointerDown: ignore, onNodePointerMove: ignore, onNodePointerUp: ignore, onResizePointerDown: ignore, onImageError: ignore };
// 要素を黒か白の影絵にして、粒の形に切り抜く。
const SILHOUETTES: readonly { tone: GrainTone; filter: string }[] = [{ tone: "dark", filter: "brightness(0)" }, { tone: "light", filter: "brightness(0) invert(1)" }];

function isOpaque(fill: Paint, resolve: (color: Color) => string): boolean {
  const solid = (color: Color) => parseHexColor(resolve(color)).alpha === 1;
  if (typeof fill === "string" || fill.type === "palette") return solid(fill);
  if (fill.type === "pattern") return fill.background !== null && solid(fill.background);
  return fill.stops.every((stop) => solid(stop.color));
}

/** 枠の中がすべて不透明に塗られているか。このときは要素を写さず、枠の形に粒を重ねるだけで済む。 */
function fillsBox(node: DocumentNode, resolve: (color: Color) => string): boolean {
  return (node.type === "rectangle" || (node.type === "frame" && node.clipContent)) && fillPaints(node.style.fill).some((paint) => isOpaque(paint, resolve));
}

/** 要素の描かれている部分だけに重ねる粒。模様は要素の左上から並べ、要素と一緒に回る。 */
export function GrainOverlay({ node, resolve }: { node: DocumentNode; resolve: (color: Color) => string }) {
  const { grain } = node;
  if (!grain) return null;
  const tiled = `${GRAIN_TILE_SIZE}px ${GRAIN_TILE_SIZE}px`;
  if (fillsBox(node, resolve)) return <span className="canvas-grain" aria-hidden="true" style={{ backgroundImage: `url(${grainImageUrl(grain, "both")})`, backgroundSize: tiled }} />;
  const { grain: _grain, blendMode: _blendMode, flipX: _flipX, flipY: _flipY, ...plain } = node;
  const copy = { ...plain, x: REACH, y: REACH, rotation: 0, opacity: 1, blur: 0, backdropBlur: undefined, shadows: [] } as DocumentNode;
  return SILHOUETTES.map(({ tone, filter }) => {
    const mask = `url(${grainImageUrl(grain, tone)})`;
    const style: CSSProperties = { inset: -REACH, borderRadius: 0, filter, maskImage: mask, WebkitMaskImage: mask, maskSize: tiled, WebkitMaskSize: tiled };
    return <span key={tone} className="canvas-grain" aria-hidden="true" inert style={style}>
      <CopyContext.Provider value><CanvasNode node={copy} selectedId={null} selectedIds={[]} interaction={INERT} /></CopyContext.Provider>
    </span>;
  });
}
