import { blursBackdrop } from "@/document/backdrop.ts";
import { embeddedFontCssName } from "@/document/fonts.ts";
import { errorMessage } from "@/document/errors.ts";
import { paintNode } from "@/export/paintNode.ts";
import { Result } from "@praha/byethrow";
import type { ThemedColorResolver } from "@/document/colorRef.ts";
import { browserEnvironment, type RenderEnvironment } from "@/export/renderEnvironment.ts";
import { createDefinitions, escapeXml, svgElement } from "@/export/svgMarkup.ts";
import type { Document, EmbeddedFont, FrameNode } from "@/document/types.ts";
import { type FrameMoment, resolveExportedFrame } from "@/export/exportedFrame.ts";
import { nodeSvg, placeSvg } from "@/export/nodeSvg.ts";

/** 文字に使った埋め込みフォントを、SVG だけで表示できるように中に含める。 */
function fontFaces(fonts: readonly EmbeddedFont[], families: ReadonlySet<string>): string {
  const rules = fonts.filter((font) => [...families].some((family) => family.includes(`"${embeddedFontCssName(font.family)}"`))).map(({ family, weight, style, source }) =>
    `@font-face { font-family: "${embeddedFontCssName(family)}"; font-weight: ${weight[0] === weight[1] ? weight[0] : weight.join(" ")}; font-style: ${style}; src: url("${source}"); }`);
  return rules.length > 0 ? svgElement("style", {}, escapeXml(rules.join("\n"))) : "";
}

/** 背景をぼかす要素の、ぼかした背景の画像。フレームを PNG と同じ処理で描きながら集める。 */
async function blurredBackdrops(frame: FrameNode, resolve: ThemedColorResolver, environment: RenderEnvironment): Promise<Result.Result<string[], Error>> {
  const backdrops: string[] = [];
  if (!blursBackdrop(frame)) return Result.succeed(backdrops);
  const canvas = environment.createCanvas();
  canvas.width = Math.round(frame.width);
  canvas.height = Math.round(frame.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return Result.fail(new Error("背景ぼかしの描画領域を作成できません"));
  const painted = await paintNode(ctx, frame, { ...environment, onBackdrop: (blurred) => { backdrops.push(blurred.toDataURL("image/png")); } }, resolve);
  return Result.isFailure(painted) ? painted : Result.succeed(backdrops);
}

/** 文書の中のフレームを、ほかのファイルを参照しない SVG にする。文字は文字のまま残す。 */
export async function renderFrameSvg(document: Document, frameId: string, environment: RenderEnvironment = browserEnvironment, moment: FrameMoment = {}): Promise<Result.Result<Blob, Error>> {
  try {
    const measure = environment.createCanvas().getContext("2d");
    if (!measure) return Result.fail(new Error("文字を計測する領域を作成できません"));
    const exported = await resolveExportedFrame(document, frameId, measure, environment, moment);
    if (Result.isFailure(exported)) return exported;
    const { frame, notes, resolve } = exported.value;
    const definitions = createDefinitions(`nodi-${frameId.replace(/[^\w-]/g, "")}`);
    const families = new Set<string>();
    const backdrops = await blurredBackdrops(frame, resolve, environment);
    if (Result.isFailure(backdrops)) return backdrops;
    const parts: string[] = [];
    for (const node of [frame, ...notes]) {
      const drawn = await nodeSvg({ measure, environment, definitions, families, backdrops: backdrops.value }, node, resolve);
      if (Result.isFailure(drawn)) return drawn;
      parts.push(placeSvg(drawn.value));
    }
    const { width, height } = frame;
    const markup = svgElement("svg", { xmlns: "http://www.w3.org/2000/svg", "xmlns:xlink": "http://www.w3.org/1999/xlink", width, height, viewBox: `0 0 ${width} ${height}`,
      // macOS のブラウザーで、文字を編集画面と同じ太さに描く。
      style: "-webkit-font-smoothing: antialiased" },
      fontFaces(document.fonts ?? [], families) + svgElement("defs", {}, definitions.markup()) + parts.join(""));
    return Result.succeed(new Blob([`<?xml version="1.0" encoding="UTF-8"?>\n${markup}\n`], { type: "image/svg+xml" }));
  } catch (error) {
    return Result.fail(new Error(`SVG を生成できません: ${errorMessage(error)}`));
  }
}
