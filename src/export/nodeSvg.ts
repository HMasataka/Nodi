import { canBlurBackdrop } from "@/document/backdrop.ts";
import { canvasGradient } from "@/export/paintShapes.ts";
import { iconShape } from "@/document/iconLibrary.ts";
import { imagePlacement } from "@/document/imagePlacement.ts";
import { noteText } from "@/document/notes.ts";
import type { RenderEnvironment } from "@/export/renderEnvironment.ts";
import { Result } from "@praha/byethrow";
import { STROKE_MITER_LIMIT } from "@/document/stroke.ts";
import { textOutline } from "@/rendering/textLayout.ts";
import { textSvg } from "@/export/svgText.ts";
import type { ThemedColorResolver } from "@/document/colorRef.ts";
import { borderClip, borderPaths } from "@/document/borderPath.ts";
import { boxShape, commandBounds, ellipseShape, type PathCommand, pathToString, type ResolvedConicFill, type ResolvedFill, roundedRectPath, type ShapePaths, vectorShape } from "@/document/shapePath.ts";
import { type ColorMatrix, imageFilterMatrices } from "@/document/imageFilters.ts";
import { type DocumentNode, type FrameNode, type Grain, type IconNode, type ImageNode, NOTE_STYLE, type Shadow } from "@/document/types.ts";
import { drawGrainTile, GRAIN_TILE_SIZE } from "@/rendering/grain.ts";
import { gradientRecorder, paintAttributes, type RecordedGradient, type SvgDefinitions, svgElement } from "@/export/svgMarkup.ts";
import { hasBlendedChild, maskGroups, type MaskNode, maskOutline, maskPath, maskRule, maskText } from "@/document/masks.ts";
import { nodeTransform, transformPoint } from "@/document/transform.ts";

/** 円錐グラデーションを画像にするときの、要素の座標に対する倍率と、1辺の上限（px）。 */
const RASTER_SCALE = 2;
const MAX_RASTER_SIZE = 4096;

export interface SvgContext {
  /** 文字の計測に使う Canvas。 */
  measure: CanvasRenderingContext2D;
  environment: RenderEnvironment;
  definitions: SvgDefinitions;
  /** 文字に使った書体の指定。 */
  families: Set<string>;
  /** 背景ぼかしの画像。PNG と SVG は要素を同じ順に描くので、前から順に使う。 */
  backdrops: string[];
}

interface Area { left: number; top: number; right: number; bottom: number }
/** 描いた要素。描画モードは、切り抜く枠の外側で掛けるので、まだ付けずに持つ。`backdrop` は要素の下に敷く、ぼかした背景で、下の色と混ぜない。 */
interface Painted { markup: string; blendMode?: string; backdrop?: string }
type Painting = Promise<Result.Result<Painted, Error>>;

const areaAttributes = ({ left, top, right, bottom }: Area) => ({ x: left, y: top, width: right - left, height: bottom - top });
const expand = ({ left, top, right, bottom }: Area, by: number): Area => ({ left: left - by, top: top - by, right: right + by, bottom: bottom + by });
const union = (first: Area, second: Area): Area => ({ left: Math.min(first.left, second.left), top: Math.min(first.top, second.top), right: Math.max(first.right, second.right), bottom: Math.max(first.bottom, second.bottom) });
const reference = (id: string) => `url(#${id})`;

/** 影とぼかしが、中身から外へ広がる量。 */
function effectReach(node: DocumentNode): number {
  return node.blur * 3 + Math.max(0, ...node.shadows.map((shadow) => Math.max(Math.abs(shadow.offsetX), Math.abs(shadow.offsetY)) + shadow.blur * 1.5 + Math.abs(shadow.spread))) + 2;
}

/** 要素の左上から見た、中身を描く範囲。影とぼかしは含まない。フィルターの範囲は、狭すぎると切れ、広すぎると粗くなる。 */
function contentArea(node: DocumentNode): Area {
  const box = { left: 0, top: 0, right: node.width, bottom: node.height };
  switch (node.type) {
    case "text": return expand(box, textOutline(node)?.width ?? 0);
    case "icon": return expand(box, node.style.strokeWidth);
    case "rectangle":
    case "ellipse": return expand(box, (node.style.stroke?.width ?? 0) * 2);
    case "path": return expand(union(box, commandBounds(vectorShape(node, () => "#000000").fill)), (node.style.stroke?.width ?? 0) * STROKE_MITER_LIMIT);
    case "frame": {
      const own = expand(box, (node.style.stroke?.width ?? 0) * 2);
      return node.clipContent ? own : node.children.filter((child) => child.visible).map(areaInParent).reduce(union, own);
    }
    default: return box;
  }
}

/** 親の座標での、影とぼかしを含む描く範囲。 */
function areaInParent(node: DocumentNode): Area {
  const { left, top, right, bottom } = expand(contentArea(node), effectReach(node));
  const transform = nodeTransform(node);
  return [{ x: left, y: top }, { x: right, y: top }, { x: left, y: bottom }, { x: right, y: bottom }].map((corner) => transformPoint(transform, corner))
    .map(({ x, y }) => ({ left: x, top: y, right: x, bottom: y })).reduce(union);
}

const pathElement = (commands: PathCommand[], attributes: Parameters<typeof svgElement>[1]) => svgElement("path", { d: pathToString(commands), ...attributes });

function clipReference({ definitions }: SvgContext, commands: PathCommand[], rule?: string): string {
  return reference(definitions.define((id) => svgElement("clipPath", { id }, pathElement(commands, { "clip-rule": rule }))));
}

/** 円錐グラデーションは SVG にないので、画像にして図形の形で切り抜く。 */
function conicSvg(context: SvgContext, shape: ShapePaths, fill: ResolvedConicFill, width: number, height: number, area: Area): Result.Result<string, Error> {
  const canvas = context.environment.createCanvas();
  const placed = areaAttributes(area);
  const scale = Math.min(RASTER_SCALE, MAX_RASTER_SIZE / Math.max(placed.width, placed.height, 1));
  canvas.width = Math.max(1, Math.ceil(placed.width * scale));
  canvas.height = Math.max(1, Math.ceil(placed.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return Result.fail(new Error("円錐グラデーションの描画領域を作成できません"));
  ctx.scale(canvas.width / Math.max(placed.width, 1), canvas.height / Math.max(placed.height, 1));
  ctx.translate(-area.left, -area.top);
  ctx.fillStyle = canvasGradient(ctx, fill, width, height);
  ctx.fillRect(area.left, area.top, placed.width, placed.height);
  return Result.succeed(svgElement("g", { "clip-path": clipReference(context, shape.fill, shape.fillRule) },
    svgElement("image", { ...placed, preserveAspectRatio: "none", "xlink:href": canvas.toDataURL("image/png") })));
}

function plainPaint(context: SvgContext, name: "fill" | "stroke", paint: Exclude<ResolvedFill, { type: "conic" | "pattern" }>, width: number, height: number) {
  if (typeof paint === "string") return paintAttributes(name, paint);
  const gradient = canvasGradient(gradientRecorder as unknown as CanvasRenderingContext2D, paint, width, height) as unknown as RecordedGradient;
  return paintAttributes(name, gradient.reference(context.definitions));
}

function shapeSvg(context: SvgContext, shape: ShapePaths, node: DocumentNode): Result.Result<string, Error> {
  const { width, height } = node;
  const parts: string[] = [];
  for (const fill of shape.fillColors) {
    if (typeof fill !== "string" && fill.type === "conic") {
      const conic = conicSvg(context, shape, fill, width, height, contentArea(node));
      if (Result.isFailure(conic)) return conic;
      parts.push(conic.value);
    } else if (typeof fill !== "string" && fill.type === "pattern") {
      if (fill.background !== null) parts.push(pathElement(shape.fill, { ...paintAttributes("fill", fill.background), "fill-rule": shape.fillRule }));
      parts.push(svgElement("g", { "clip-path": clipReference(context, shape.fill, shape.fillRule) }, pathElement(fill.lines, {
        fill: "none", ...paintAttributes("stroke", fill.color), "stroke-width": fill.width, "stroke-linecap": fill.dash ? "round" : undefined, "stroke-dasharray": fill.dash?.join(" ") })));
    } else parts.push(pathElement(shape.fill, { ...plainPaint(context, "fill", fill, width, height), "fill-rule": shape.fillRule }));
  }
  if (!shape.stroke) return Result.succeed(parts.join(""));
  const line = pathElement(shape.stroke, { fill: "none", ...plainPaint(context, "stroke", shape.strokeColor, width, height), "stroke-width": shape.strokeWidth,
    "stroke-linecap": shape.strokeCap, "stroke-linejoin": shape.strokeJoin, "stroke-miterlimit": STROKE_MITER_LIMIT, "stroke-dasharray": shape.strokeDash?.join(" ") });
  if (shape.strokeSide === "inside") parts.push(svgElement("g", { "clip-path": clipReference(context, shape.fill, shape.fillRule) }, line));
  else if (shape.strokeSide === "outside") {
    const area = areaAttributes(contentArea(node));
    const mask = context.definitions.define((id) => svgElement("mask", { id, maskUnits: "userSpaceOnUse", ...area },
      svgElement("rect", { ...area, fill: "#ffffff" }) + pathElement(shape.fill, { fill: "#000000", "fill-rule": shape.fillRule })));
    parts.push(svgElement("g", { mask: reference(mask) }, line));
  } else parts.push(line);
  return Result.succeed(parts.join(""));
}

function borderSvg(context: SvgContext, { width, height, style }: Extract<DocumentNode, { type: "rectangle" | "frame" }>, resolve: ThemedColorResolver): string {
  const edges = borderPaths(width, height, style, resolve).map((edge) => pathElement(edge.commands, paintAttributes("fill", edge.color))).join("");
  const clip = borderClip(width, height, style);
  return clip && edges ? svgElement("g", { "clip-path": clipReference(context, clip) }, edges) : edges;
}

function iconSvg(node: IconNode, resolve: ThemedColorResolver): string {
  const shape = iconShape(node);
  if (!shape) return "";
  const color = resolve(node.style.color);
  return pathElement(shape.stroke, { fill: "none", ...paintAttributes("stroke", color), "stroke-width": shape.strokeWidth, "stroke-linecap": "round", "stroke-linejoin": "round" })
    + (shape.fill.length > 0 ? pathElement(shape.fill, paintAttributes("fill", color)) : "");
}

const matrixValues = ({ coefficients, bias }: ColorMatrix) =>
  `${[0, 3, 6].map((row) => `${coefficients.slice(row, row + 3).map((value) => Number(value.toFixed(5))).join(" ")} 0 ${Number((bias / 255).toFixed(5))}`).join(" ")} 0 0 0 1 0`;

async function imageSvg(context: SvgContext, node: ImageNode): Promise<Result.Result<string, Error>> {
  const { naturalWidth, naturalHeight } = await context.environment.loadImage(node.source);
  if (naturalWidth === 0 || naturalHeight === 0) return Result.fail(new Error(`画像を描画できません: ${node.name}`));
  const { definitions } = context;
  const { sx, sy, sw, sh, dx, dy, dw, dh } = imagePlacement(naturalWidth, naturalHeight, node.width, node.height, node.style);
  // 同じ画像を何度も使っても、データは1回だけ書く。
  const image = definitions.define((id) => svgElement("image", { id, width: naturalWidth, height: naturalHeight, preserveAspectRatio: "none", "xlink:href": node.source }));
  const [scaleX, scaleY] = [dw / sw, dh / sh];
  const used = svgElement("use", { "xlink:href": `#${image}`, transform: `matrix(${scaleX} 0 0 ${scaleY} ${dx - sx * scaleX} ${dy - sy * scaleY})` });
  const matrices = imageFilterMatrices(node.style.filters);
  const filter = matrices.length > 0 ? reference(definitions.define((id) => svgElement("filter", { id, filterUnits: "userSpaceOnUse", x: 0, y: 0, width: node.width, height: node.height, "color-interpolation-filters": "sRGB" },
    matrices.map((matrix) => svgElement("feColorMatrix", { type: "matrix", values: matrixValues(matrix) })).join("")))) : undefined;
  return Result.succeed(svgElement("g", { "clip-path": clipReference(context, roundedRectPath(0, 0, node.width, node.height, node.style.cornerRadii)) },
    filter ? svgElement("g", { filter }, used) : used));
}

/** 影だけを描くフィルター。`kind` の影を、前の影ほど上に重ねる。 */
function shadowFilter({ definitions }: SvgContext, node: DocumentNode, kind: Shadow["kind"], resolve: ThemedColorResolver): string | undefined {
  const inner = kind === "inner";
  const primitives: string[] = [];
  const layers = node.shadows.filter((shadow) => shadow.kind === kind).map((shadow, index) => {
    const key = `shadow${index}`;
    const color = paintAttributes("fill", resolve(shadow.color));
    let shape = "SourceAlpha";
    if (shadow.spread !== 0) {
      shape = `${key}-spread`;
      primitives.push(svgElement("feMorphology", { in: "SourceAlpha", operator: shadow.spread > 0 === inner ? "erode" : "dilate", radius: Math.abs(shadow.spread), result: shape }));
    }
    primitives.push(
      svgElement("feOffset", { in: shape, dx: shadow.offsetX, dy: shadow.offsetY, result: `${key}-offset` }),
      svgElement("feGaussianBlur", { in: `${key}-offset`, stdDeviation: shadow.blur / 2, result: `${key}-blur` }),
      svgElement("feFlood", { "flood-color": color.fill, "flood-opacity": color["fill-opacity"], result: `${key}-flood` }),
      // 内側の影は、色から形を抜いて作る。形を反転してぼかすと同じ結果になるが、WebKit は画像の外側を計算に含めないので、枠の端に近い影が消える。
      svgElement("feComposite", { in: `${key}-flood`, in2: `${key}-blur`, operator: inner ? "out" : "in", result: key }));
    if (inner) primitives.push(svgElement("feComposite", { in: key, in2: "SourceAlpha", operator: "in", result: key }));
    return svgElement("feMergeNode", { in: key });
  });
  if (layers.length === 0) return undefined;
  const area = areaAttributes(expand(contentArea(node), effectReach(node)));
  return reference(definitions.define((id) => svgElement("filter", { id, filterUnits: "userSpaceOnUse", ...area, "color-interpolation-filters": "sRGB" }, primitives.join("") + svgElement("feMerge", {}, layers.reverse().join("")))));
}

/**
 * ぼかしてから影を付ける。外側の影は要素の下、内側の影は要素の上に重ねる（編集画面・PNG と同じ順）。
 * 影は要素の写しから別に描く。Safari は、フィルターを掛けた中身の半透明な色を linearRGB で混ぜるので、要素ごとフィルターに通すと色が変わる。
 */
function withEffects(context: SvgContext, node: DocumentNode, contents: string, resolve: ThemedColorResolver): string {
  const { definitions } = context;
  // shortcut: ぼかした要素の中の半透明な色は、Safari では薄くなる。避けるには、ぼかす要素を画像にする。
  const body = node.blur === 0 ? contents : svgElement("g", { filter: reference(definitions.define((id) => svgElement("filter", { id, filterUnits: "userSpaceOnUse", ...areaAttributes(expand(contentArea(node), effectReach(node))), "color-interpolation-filters": "sRGB" },
    svgElement("feGaussianBlur", { stdDeviation: node.blur })))) }, contents);
  if (node.shadows.length === 0) return body;
  const copied = definitions.uniqueId();
  const shadows = (kind: Shadow["kind"]) => {
    const filter = shadowFilter(context, node, kind, resolve);
    return filter ? svgElement("g", { filter }, svgElement("use", { "xlink:href": `#${copied}` })) : "";
  };
  return shadows("outer") + svgElement("g", { id: copied }, body) + shadows("inner");
}

/** 描いた要素に、描かれている部分だけ粒を重ねる。 */
function withGrain({ definitions, environment }: SvgContext, node: DocumentNode, grain: Grain, body: string): Result.Result<string, Error> {
  const canvas = environment.createCanvas();
  if (!drawGrainTile(canvas, grain, "both")) return Result.fail(new Error("ノイズの描画領域を作成できません"));
  const source = canvas.toDataURL("image/png");
  const tile = { width: GRAIN_TILE_SIZE, height: GRAIN_TILE_SIZE };
  const pattern = definitions.define((id) => svgElement("pattern", { id, patternUnits: "userSpaceOnUse", ...tile }, svgElement("image", { ...tile, "xlink:href": source })));
  // 要素を白い影絵にして、粒を切り抜くマスクに使う。
  const area = areaAttributes(contentArea(node));
  const white = definitions.define((id) => svgElement("filter", { id, filterUnits: "userSpaceOnUse", ...area, "color-interpolation-filters": "sRGB" },
    svgElement("feColorMatrix", { type: "matrix", values: "0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 1 0" })));
  const copied = definitions.uniqueId();
  const mask = definitions.define((id) => svgElement("mask", { id, maskUnits: "userSpaceOnUse", ...area }, svgElement("g", { filter: reference(white) }, svgElement("use", { "xlink:href": `#${copied}` }))));
  return Result.succeed(svgElement("g", { id: copied }, body) + svgElement("rect", { ...area, fill: reference(pattern), mask: reference(mask) }));
}

export const placeSvg = ({ markup, blendMode, backdrop = "" }: Painted) => backdrop + (blendMode ? svgElement("g", { style: `mix-blend-mode: ${blendMode}` }, markup) : markup);

/** 切り抜く枠に入れる。枠の中と外は混ざらないので、混ぜて描く要素があれば1つずつ枠に入れ、枠のほうを混ぜる。 */
function clipped(items: Painted[], attributes: { "clip-path": string } | { mask: string }): Painted[] {
  if (items.some((item) => item.blendMode)) return items.map(({ markup, blendMode, backdrop }) => ({ blendMode, markup: svgElement("g", attributes, markup), backdrop: backdrop && svgElement("g", attributes, backdrop) }));
  return [{ markup: svgElement("g", attributes, items.map(placeSvg).join("")) }];
}

/** マスクの形で切り抜く指定。文字は、白い文字のマスクにする。 */
function maskAttributes(context: SvgContext, mask: MaskNode, resolve: ThemedColorResolver): { "clip-path": string } | { mask: string } {
  if (mask.type !== "text") return { "clip-path": clipReference(context, maskPath(mask), maskRule(mask)) };
  const white = Object.assign(() => "#ffffff", { withTheme: resolve.withTheme });
  const letters = svgElement("g", { transform: transformAttribute(mask) }, textSvg(context.measure, maskText(mask), white, context.definitions, context.families));
  return { mask: reference(context.definitions.define((id) => svgElement("mask", { id, maskUnits: "userSpaceOnUse", ...areaAttributes(areaInParent(maskText(mask))) }, letters))) };
}

async function frameSvg(context: SvgContext, node: FrameNode, resolve: ThemedColorResolver): Promise<Result.Result<string, Error>> {
  const shape = boxShape(node.width, node.height, node.style, resolve);
  const background = shapeSvg(context, shape, node);
  if (Result.isFailure(background)) return background;
  let items: Painted[] = [];
  for (const group of maskGroups(node.children)) {
    const painted: Painted[] = [];
    for (const child of group.children) {
      const result = await nodeSvg(context, child, resolve);
      if (Result.isFailure(result)) return result;
      if (result.value.markup) painted.push(result.value);
    }
    if (painted.length > 0) items.push(...(group.mask ? clipped(painted, maskAttributes(context, group.mask, resolve)) : painted));
  }
  if (node.clipContent && items.length > 0) items = clipped(items, { "clip-path": clipReference(context, shape.fill) });
  return Result.succeed(background.value + items.map(placeSvg).join("") + borderSvg(context, node, resolve));
}

// 種類ごとの描画。要素の左上を原点にする。
async function contentsSvg(context: SvgContext, node: DocumentNode, resolve: ThemedColorResolver): Promise<Result.Result<string, Error>> {
  switch (node.type) {
    case "frame": return frameSvg(context, node, resolve);
    case "image": return imageSvg(context, node);
    case "text": return Result.succeed(textSvg(context.measure, node, resolve, context.definitions, context.families));
    case "rectangle": {
      const shape = shapeSvg(context, boxShape(node.width, node.height, node.style, resolve), node);
      return Result.isFailure(shape) ? shape : Result.succeed(shape.value + borderSvg(context, node, resolve));
    }
    case "ellipse": return shapeSvg(context, ellipseShape(node.width, node.height, node.style, resolve), node);
    case "path": return shapeSvg(context, vectorShape(node, resolve), node);
    case "icon": return Result.succeed(iconSvg(node, resolve));
    case "note": {
      const card = roundedRectPath(0, 0, node.width, node.height, { topLeft: NOTE_STYLE.cornerRadius, topRight: NOTE_STYLE.cornerRadius, bottomRight: NOTE_STYLE.cornerRadius, bottomLeft: NOTE_STYLE.cornerRadius });
      const body = await nodeSvg(context, noteText(node), resolve);
      return Result.isFailure(body) ? body : Result.succeed(svgElement("g", { "clip-path": clipReference(context, card) }, pathElement(card, { fill: NOTE_STYLE.background }) + body.value.markup));
    }
    // インスタンスは、描く前に定義の要素に置き換えられている。
    case "instance": return Result.succeed("");
    default: return node satisfies never;
  }
}

function transformAttribute(node: DocumentNode): string | undefined {
  const { a, b, c, d, e, f } = nodeTransform(node);
  if (a === 1 && b === 0 && c === 0 && d === 1) return e === 0 && f === 0 ? undefined : `translate(${e} ${f})`;
  return `matrix(${a} ${b} ${c} ${d} ${e} ${f})`;
}

/** 要素の下に敷く、ぼかした背景。SVG には後ろに描いたものをぼかす機能がないので、PNG の描画で作った画像を使う。 */
function backdropSvg(context: SvgContext, node: DocumentNode): string | undefined {
  if (!canBlurBackdrop(node) || node.backdropBlur === undefined) return undefined;
  const image = svgElement("image", { width: Math.ceil(node.width), height: Math.ceil(node.height), "xlink:href": context.backdrops.shift() });
  return svgElement("g", { transform: transformAttribute(node), opacity: node.opacity === 1 ? undefined : node.opacity },
    svgElement("g", { "clip-path": clipReference(context, maskOutline(node), maskRule(node)) }, image));
}

/** 要素とその子孫を SVG にする。粒・ぼかし・影・不透明度の順に掛け、描画モードは呼び出し側が `placeSvg` で付ける。 */
export async function nodeSvg(context: SvgContext, node: DocumentNode, inherited: ThemedColorResolver): Painting {
  const resolve = node.type === "frame" ? inherited.withTheme(node.theme) : inherited;
  if (node.opacity === 0) return Result.succeed({ markup: "" });
  const backdrop = backdropSvg(context, node);
  const contents = await contentsSvg(context, node, resolve);
  if (Result.isFailure(contents)) return contents;
  const body = node.grain ? withGrain(context, node, node.grain, contents.value) : contents;
  if (Result.isFailure(body)) return body;
  return Result.succeed({ blendMode: node.blendMode, backdrop, markup: svgElement("g", {
    transform: transformAttribute(node), opacity: node.opacity === 1 ? undefined : node.opacity,
    style: node.type === "frame" && hasBlendedChild(node) ? "isolation: isolate" : undefined,
  }, withEffects(context, node, body.value, resolve)) });
}
