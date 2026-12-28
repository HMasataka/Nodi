import type { ReactNode } from "react";

import { parseHexColor } from "@/rendering/shadowPixels.ts";
import type { Color, Shadow } from "@/document/types";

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
