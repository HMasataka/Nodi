import { Result } from "@praha/byethrow";
import { canonicalStroke, defaultStrokeAlign } from "@/document/stroke.ts";
import { FillRule, type Path, PathBoolean, PathBooleanOperation, pathFromPathData, pathSegmentBoundingBox, pathToPathData } from "path-bool";

import { collectNodes } from "@/document/documentNodes.ts";
import { nodeTransform } from "@/document/transform.ts";
import { parseSvgPathData } from "@/document/svgPathData.ts";
import { resolveDocumentVariables } from "@/document/variables.ts";
import { vectorPathIssue } from "@/document/vectorPath.ts";
import { boxShape, ellipseShape, pathToString, type ShapePaths, transformPath, vectorShape } from "@/document/shapePath.ts";
import { childGroups, mapChildGroups } from "@/document/childGroups.ts";
import { type Document, type DocumentNode, type EllipseNode, newNodeAttributes, type PathNode, type RectangleNode, SHAPE_OPERATIONS, type ShapeOperation, type VectorPathCommand } from "@/document/types.ts";
import { findNode, findParent } from "@/document/commands/tree.ts";
import { uniqueId, usedNodeIds } from "@/document/commands/naming.ts";

type Shape = RectangleNode | EllipseNode | PathNode;

const LIBRARY_OPERATIONS: Record<ShapeOperation, PathBooleanOperation> = {
  union: PathBooleanOperation.Union, subtract: PathBooleanOperation.Difference, intersect: PathBooleanOperation.Intersection,
};

const isShape = (node: DocumentNode | undefined): node is Shape => node?.type === "rectangle" || node?.type === "ellipse" || node?.type === "path";

/** 選んだ要素を1つの図形に合成できなければ、その理由を返す。 */
export function combineIssue(document: Document, ids: readonly string[]): string | null {
  const selected = [...new Set(ids)];
  const missing = selected.find((id) => !findNode(document, id));
  if (missing !== undefined) return `要素が見つかりません: ${missing}`;
  const nodes = selected.map((id) => findNode(document, id));
  if (nodes.length < 2 || !nodes.every(isShape)) return "矩形・楕円・パスを2つ以上指定してください";
  if (nodes.some((node) => node.isMask)) return "マスクは合成できません";
  const parent = findParent(document, selected[0]);
  // インスタンスの slot は、slot ごとに別の並びになる。
  const groups = parent ? childGroups(parent).map((group) => group.nodes) : [document.children];
  if (!groups.some((group) => nodes.every((node) => group.includes(node)))) return "同じ親の図形を指定してください";
  if (parent?.type === "frame" && parent.layoutMode !== "none") return "自動レイアウトの中の図形は合成できません";
  return null;
}

function outlineOf(node: Shape): ShapePaths {
  // 輪郭だけを使うので、色は解決しない。
  const noColor = () => "";
  if (node.type === "path") return vectorShape(node, noColor);
  return node.type === "ellipse" ? ellipseShape(node.width, node.height, node.style, noColor) : boxShape(node.width, node.height, node.style, noColor);
}

/** 塗りと同じく、開いたままの部分も閉じた形として扱う。ライブラリは開いた線を捨てる。 */
function closeSubpaths(commands: VectorPathCommand[]): VectorPathCommand[] {
  return commands.flatMap((command, index) => {
    const next = commands[index + 1];
    const ends = command.kind !== "close" && (next === undefined || next.kind === "move");
    return ends ? [command, { kind: "close" as const }] : [command];
  });
}

/** 親の座標での輪郭。円弧は反転に耐えるよう、先に曲線へ直してから移す。 */
function outlineInParent(node: Shape): Result.Result<{ path: Path; fillRule: FillRule }, Error> {
  const { fill, fillRule } = outlineOf(node);
  const curves = parseSvgPathData(pathToString(fill), { x: 0, y: 0, width: 1, height: 1 });
  if (Result.isFailure(curves)) return curves;
  const data = pathToString(transformPath(closeSubpaths(curves.value), nodeTransform(node)));
  return Result.succeed({ path: [...pathFromPathData(data)], fillRule: fillRule === "evenodd" ? FillRule.EvenOdd : FillRule.NonZero });
}

/**
 * 同じ親の図形を1つのパスに置き換える。塗り・線・効果と重なり順は一番下の図形を引き継ぎ、型抜きは一番下の図形から上の図形を抜く。
 */
export function combineShapes(document: Document, ids: readonly string[], operation: ShapeOperation): Result.Result<{ document: Document; node: PathNode }, Error> {
  if (!SHAPE_OPERATIONS.includes(operation)) return Result.fail(new Error(`合成の種類は ${SHAPE_OPERATIONS.join("・")} で指定してください`));
  const issue = combineIssue(document, ids);
  if (issue) return Result.fail(new Error(issue));
  const selected = new Set(ids);
  // 変数を参照する角丸は、値に直した形で合成する。並びは下から順になる。
  const shapes = collectNodes(resolveDocumentVariables(document).children).filter((node): node is Shape => selected.has(node.id) && isShape(node));
  const outlines = [];
  for (const shape of shapes) {
    const outline = outlineInParent(shape);
    if (Result.isFailure(outline)) return outline;
    outlines.push(outline.value);
  }
  const paths = new PathBoolean(outlines).get(LIBRARY_OPERATIONS[operation]);
  const boxes = paths.flat().map(pathSegmentBoundingBox);
  if (boxes.length === 0) return Result.fail(new Error(operation === "intersect" ? "図形が重なっていないため、合成すると何も残りません" : "合成すると何も残りません"));
  const x = Math.min(...boxes.map((box) => box.left));
  const y = Math.min(...boxes.map((box) => box.top));
  const width = Math.max(...boxes.map((box) => box.right)) - x;
  const height = Math.max(...boxes.map((box) => box.bottom)) - y;
  const commands = parseSvgPathData(paths.map((path) => pathToPathData(path)).join(" "), { x, y, width, height });
  if (Result.isFailure(commands)) return commands;
  // 穴の向きによらず抜けるよう、偶奇で塗る。
  const pathIssue = vectorPathIssue(commands.value, "evenodd");
  if (pathIssue) return Result.fail(new Error(pathIssue));
  const bottom = findNode(document, shapes[0].id) as Shape;
  const { opacity, shadows, blur, blendMode, visible, layoutPositioning, annotation, name, page } = bottom;
  const node: PathNode = {
    ...newNodeAttributes(), id: uniqueId("nd_", usedNodeIds(document)), type: "path", name, x, y, width, height, opacity, shadows, blur, visible,
    ...(blendMode ? { blendMode } : {}), ...(layoutPositioning ? { layoutPositioning } : {}), ...(annotation ? { annotation } : {}), ...(page === undefined ? {} : { page }),
    commands: commands.value, fillRule: "evenodd", style: { fill: bottom.style.fill, stroke: bottom.style.stroke && canonicalStroke({ align: defaultStrokeAlign(bottom.type), ...bottom.style.stroke }, "path") },
  };
  const replace = (nodes: DocumentNode[]): DocumentNode[] => nodes.flatMap((item) => {
    if (item.id === bottom.id) return [node];
    return selected.has(item.id) ? [] : [mapChildGroups(item, replace)];
  });
  return Result.succeed({ document: { ...document, children: replace(document.children) }, node });
}
