import { noteText } from "@/document/notes.ts";
import { resolveDocumentSpacing } from "@/document/spacing.ts";
import { resolveDocumentVariables } from "@/document/variables.ts";
import { DEFAULT_GRID_COLUMNS, type Document, type DocumentNode, type FrameNode, type GridColumn, NOTE_STYLE } from "@/document/types.ts";

/**
 * テキストなど内容から必要なサイズを測る関数。`wrapWidth` を渡すと、その幅で折り返した
 * ときの高さを返す。省略時は `hug` を格納済みサイズへフォールバックする。
 * `baseline` は、文字を持つ要素の上端から最初の行のベースラインまでの距離。
 */
export interface LayoutMeasure {
  (node: DocumentNode, wrapWidth?: number): { width: number; height: number; baseline?: number };
}

export interface LayoutResolveOptions {
  measure?: LayoutMeasure;
}

function clampSize(value: number, min: number | undefined, max: number | undefined): number {
  if (min !== undefined && value < min) return min;
  if (max !== undefined && value > max) return max;
  return value;
}

type Axis = "width" | "height";

function constraintOf(node: DocumentNode, axis: Axis) {
  return axis === "width" ? node.widthConstraint : node.heightConstraint;
}

/** 自動レイアウトのフレームで、その向きの大きさを内容（子）から決めるか。 */
function hugsContent(frame: FrameNode, axis: Axis): boolean {
  return frame.layoutMode !== "none" && constraintOf(frame, axis).mode === "hug";
}

/**
 * 親の中での子のサイズモード。親がその向きを内容に合わせるときは、伸ばす先がないので「伸縮」の子を固定として扱う。
 */
function modeIn(child: DocumentNode, axis: Axis, parent: FrameNode) {
  const mode = constraintOf(child, axis).mode;
  return mode === "fill" && hugsContent(parent, axis) ? "fixed" : mode;
}

function clampTo(child: DocumentNode, axis: Axis, value: number): number {
  const { min, max } = constraintOf(child, axis);
  return clampSize(value, min, max);
}

function isVerticalText(node: DocumentNode): boolean {
  return node.type === "text" && node.style.writingMode === "vertical";
}

/** 内容に合わせたときの幅。テキストは1行に並べた幅、自動レイアウトのフレームは子・余白・間隔から決める。ほかは格納サイズ。 */
/** 自動レイアウトの並びに入る子か。隠した子と絶対位置の子は入れない。 */
function inFlow(child: DocumentNode): boolean {
  return child.visible && child.layoutPositioning !== "absolute";
}

function contentWidth(node: DocumentNode, measure?: LayoutMeasure): number {
  if (node.type === "text") return measure ? measure(node).width : node.width;
  if (node.type !== "frame" || node.layoutMode === "none") return node.width;
  const children = node.children.filter(inFlow);
  if (node.layoutMode === "grid") {
    const columns = columnWidths({ ...node, children }, measure);
    return columns.reduce((sum, size) => sum + size, 0) + node.gap * (columns.length - 1) + node.padding.left + node.padding.right;
  }
  const widths = children.map((child) => clampTo(child, "width", naturalWidth(child, node, measure)));
  const gaps = node.gap * Math.max(0, children.length - 1);
  const inner = node.layoutMode === "horizontal" ? widths.reduce((sum, size) => sum + size, 0) + gaps : Math.max(0, ...widths);
  return inner + node.padding.left + node.padding.right;
}

/** 子を文字のベースラインでそろえるか。縦並びではそろえる向きがないので、始点にそろえる。 */
function alignsBaseline(frame: FrameNode): boolean {
  return frame.layoutMode !== "vertical" && frame.alignItems === "baseline";
}

/** 中まで解決した要素の、上端から最初の行のベースラインまでの距離。文字を持たなければ undefined。 */
function textBaseline(node: DocumentNode, measure?: LayoutMeasure): number | undefined {
  if (!node.visible) return undefined;
  if (node.type === "text") return measure?.(node, node.width).baseline;
  if (node.type !== "frame") return undefined;
  const free = node.layoutMode === "none";
  const baselines = node.children.filter((child) => free || inFlow(child)).flatMap((child) => {
    const baseline = textBaseline(child, measure);
    return baseline === undefined ? [] : [child.y + baseline];
  });
  // 自由配置の子は重なり順に並ぶので、並び順ではなく一番上の行を選ぶ。
  return free && baselines.length > 0 ? Math.min(...baselines) : baselines[0];
}

/** ベースラインでそろえる位置。文字を持たない子は下端をそろえる。 */
function baselineOf(resolved: DocumentNode, measure?: LayoutMeasure): number {
  return textBaseline(resolved, measure) ?? resolved.height;
}

/** 幅を `width` にしたとき、内容に合わせた高さ。テキストはその幅で折り返した高さ。 */
function contentHeight(node: DocumentNode, width: number, measure?: LayoutMeasure): number {
  if (node.type === "text") return measure ? measure(node, width).height : node.height;
  // メモは本文を余白の内側で折り返した高さに、上下の余白を足す。
  if (node.type === "note") return measure ? Math.ceil(measure(noteText(node, width), width - NOTE_STYLE.padding * 2).height) + NOTE_STYLE.padding * 2 : node.height;
  if (node.type !== "frame" || node.layoutMode === "none") return node.height;
  const sized = { ...node, width, children: node.children.filter(inFlow) };
  const rows = rowsOf(sized, measure);
  if (rows) {
    return rowHeights(rows, measure).reduce((sum, height) => sum + height, 0) + rowGapOf(node) * Math.max(0, rows.length - 1) + node.padding.top + node.padding.bottom;
  }
  const widths = childWidths(sized, measure);
  const heights = sized.children.map((child, index) => clampTo(child, "height", naturalHeight(child, widths[index], sized, measure)));
  const gaps = node.gap * Math.max(0, heights.length - 1);
  const baselines = alignsBaseline(node)
    ? sized.children.map((child, index) => baselineOf(resolveNode({ ...child, width: widths[index], height: heights[index] }, measure), measure)) : heights.map(() => 0);
  const inner = node.layoutMode === "vertical" ? heights.reduce((sum, size) => sum + size, 0) + gaps
    : Math.max(0, ...baselines) + Math.max(0, ...heights.map((height, index) => height - baselines[index]));
  return inner + node.padding.top + node.padding.bottom;
}

function naturalWidth(child: DocumentNode, parent: FrameNode, measure?: LayoutMeasure): number {
  const mode = modeIn(child, "width", parent);
  if (mode === "fill") return 0;
  if (mode === "hug") return contentWidth(child, measure);
  return child.width;
}

function naturalHeight(child: DocumentNode, width: number, parent: FrameNode, measure?: LayoutMeasure): number {
  const mode = modeIn(child, "height", parent);
  if (mode === "fill") return 0;
  if (mode === "hug") return contentHeight(child, width, measure);
  return child.height;
}

/** 自由配置（自動レイアウトの外）の要素の大きさ。内容に合わせる向きだけ測り直し、位置は保つ。 */
function sizeFreely(node: DocumentNode, measure?: LayoutMeasure): DocumentNode {
  const hugWidth = node.widthConstraint.mode === "hug";
  const hugHeight = node.heightConstraint.mode === "hug";
  if (!hugWidth && !hugHeight) return node;
  const width = hugWidth ? clampTo(node, "width", contentWidth(node, measure)) : node.width;
  const height = hugHeight ? clampTo(node, "height", contentHeight(node, width, measure)) : node.height;
  return width === node.width && height === node.height ? node : { ...node, width, height };
}

/**
 * フレームの直接の子を、レイアウト設定とサイズ制約から位置・サイズを解決して返す。隠した子は並びに含めない。
 * テキストの高さは幅に依存するため、まず幅を解決してから高さを決める。
 * 子がフレームの場合は解決後のサイズで再帰的に子を解決する。
 */
function resolveFrameChildren(frame: FrameNode, measure?: LayoutMeasure): DocumentNode[] {
  // 隠した子と絶対位置の子は並びの計算から外し、自由配置として位置を保ったまま元の順（重なり順）に戻す。
  const placed = resolveVisibleChildren({ ...frame, children: frame.children.filter(inFlow) }, measure);
  let index = 0;
  return frame.children.map((child) => inFlow(child) ? placed[index++] : resolveFree(child, measure));
}

// 1. 幅を解決する。主軸（横並び）の fill は残りを分け、交差軸（縦並び）の fill は内寸まで伸ばす。
function childWidths(frame: FrameNode, measure?: LayoutMeasure): number[] {
  const horizontal = frame.layoutMode === "horizontal";
  const inner = Math.max(0, frame.width - frame.padding.left - frame.padding.right);
  const children = frame.children;
  // 縦書きは高さで折り返すので、横並びで高さを伸ばす子は、伸ばした高さで幅を測る。
  const innerHeight = Math.max(0, frame.height - frame.padding.top - frame.padding.bottom);
  const naturals = children.map((child) => naturalWidth(horizontal && isVerticalText(child) && modeIn(child, "height", frame) === "fill"
    ? { ...child, height: clampTo(child, "height", innerHeight) } : child, frame, measure));
  const fills = children.map((child) => modeIn(child, "width", frame) === "fill");
  if (!horizontal) return children.map((child, index) => clampTo(child, "width", fills[index] ? inner : naturals[index]));
  const gapSum = frame.gap * Math.max(0, children.length - 1);
  const extra = Math.max(0, inner - naturals.reduce((sum, size) => sum + size, 0) - gapSum);
  const fillCount = fills.filter(Boolean).length;
  const fillWidth = fillCount > 0 ? extra / fillCount : 0;
  return children.map((child, index) => clampTo(child, "width", fills[index] ? fillWidth : naturals[index]));
}

/** 子を次の行へ折り返すか。折り返しは横並びだけに効く。 */
function wrapsLines(frame: FrameNode): boolean {
  return frame.layoutMode === "horizontal" && frame.layoutWrap;
}

function rowGapOf(frame: FrameNode): number {
  return frame.rowGap ?? frame.gap;
}

/** 行の余った幅を「伸縮」の子に等しく分ける。最小・最大に当たった子はその幅に決め、残りをほかの子で分け直す。 */
function shareRowWidth(children: DocumentNode[], fills: boolean[], widths: number[], available: number): number[] {
  const result = [...widths];
  let open = children.flatMap((_, index) => fills[index] ? [index] : []);
  while (open.length > 0) {
    const used = result.reduce((sum, size, index) => sum + (open.includes(index) ? 0 : size), 0);
    const share = Math.max(0, available - used) / open.length;
    for (const index of open) result[index] = clampTo(children[index], "width", share);
    const limited = open.filter((index) => result[index] > share);
    const settled = limited.length > 0 ? limited : open.filter((index) => result[index] < share);
    if (settled.length === 0) break;
    open = open.filter((index) => !settled.includes(index));
  }
  return result;
}

/** 折り返した行ごとのフレーム。「伸縮」の子は最小の幅で入る行を決め、その行で伸ばした幅に固定しておく。 */
function wrapRows(frame: FrameNode, measure?: LayoutMeasure): FrameNode[] {
  const inner = Math.max(0, frame.width - frame.padding.left - frame.padding.right);
  const rows: { children: DocumentNode[]; widths: number[]; used: number }[] = [];
  for (const child of frame.children) {
    const width = clampTo(child, "width", naturalWidth(child, frame, measure));
    const row = rows[rows.length - 1];
    // 内容に合わせた幅は小数の和になるので、誤差で折り返さないようにする。
    if (row && row.used + frame.gap + width <= inner + 0.01) {
      row.children.push(child);
      row.widths.push(width);
      row.used += frame.gap + width;
    } else rows.push({ children: [child], widths: [width], used: width });
  }
  return rows.map(({ children, widths }) => {
    const fills = children.map((child) => modeIn(child, "width", frame) === "fill");
    const shared = shareRowWidth(children, fills, widths, inner - frame.gap * (children.length - 1));
    return { ...frame, layoutWrap: false, gridRowHeight: undefined,
      children: children.map((child, index) => fills[index] ? { ...child, width: shared[index], widthConstraint: { mode: "fixed" } } : child) };
  });
}

/** グリッドの列の幅。幅を内容に合わせるフレームでは分ける余りがないので、割合の列は、割合を保ったまま内容が収まる幅にする。 */
function columnWidths(frame: FrameNode, measure?: LayoutMeasure): number[] {
  const columns = frame.gridColumns ?? DEFAULT_GRID_COLUMNS;
  const contents = columns.map((_, column) => Math.max(0, ...frame.children.filter((_child, index) => index % columns.length === column)
    .map((child) => clampTo(child, "width", naturalWidth(child, frame, measure)))));
  const weightOf = (column: GridColumn) => column.mode === "fill" ? column.size ?? 1 : 0;
  const settled = columns.map((column, index) => {
    if (column.mode === "fixed") return column.size;
    return column.mode === "hug" ? contents[index] : 0;
  });
  const weights = columns.reduce((sum, column) => sum + weightOf(column), 0);
  const inner = frame.width - frame.padding.left - frame.padding.right - frame.gap * (columns.length - 1);
  const unit = hugsContent(frame, "width") ? Math.max(0, ...columns.map((column, index) => column.mode === "fill" ? contents[index] / weightOf(column) : 0))
    : Math.max(0, inner - settled.reduce((sum, size) => sum + size, 0)) / weights;
  return columns.map((column, index) => column.mode === "fill" ? unit * weightOf(column) : settled[index]);
}

/** グリッドの行ごとのフレーム。「伸縮」の子は、列の幅に固定しておく。 */
function gridRows(frame: FrameNode, measure?: LayoutMeasure): FrameNode[] {
  const columns = frame.gridColumns ?? DEFAULT_GRID_COLUMNS;
  const widths = columnWidths(frame, measure);
  const cells = frame.children.map((child, index): DocumentNode => {
    const column = index % columns.length;
    const stretches = child.widthConstraint.mode === "fill" && (columns[column].mode === "fixed" || !hugsContent(frame, "width"));
    return stretches ? { ...child, width: clampTo(child, "width", widths[column]), widthConstraint: { mode: "fixed" } } : child;
  });
  return Array.from({ length: Math.ceil(cells.length / columns.length) }, (_, row) => ({ ...frame, layoutMode: "horizontal", layoutWrap: false, gap: 0, justifyContent: "start",
    // 行の高さが決まっていれば、フレームの高さを内容に合わせるときも、子をその高さまで伸ばせる。
    ...(frame.gridRowHeight === undefined ? {} : { heightConstraint: { mode: "fixed" } }),
    children: cells.slice(row * columns.length, (row + 1) * columns.length) }));
}

/** 子を複数の行に並べるフレームの、行ごとのフレーム。1列に並べるフレームでは null。 */
function rowsOf(frame: FrameNode, measure?: LayoutMeasure): FrameNode[] | null {
  if (frame.layoutMode === "grid") return gridRows(frame, measure);
  return wrapsLines(frame) ? wrapRows(frame, measure) : null;
}

/** 行ごとの、子の高さから決まる高さ。 */
function rowHeights(rows: FrameNode[], measure?: LayoutMeasure): number[] {
  return rows.map((row) => row.gridRowHeight ?? contentHeight(row, row.width, measure) - row.padding.top - row.padding.bottom);
}

/** 行を上から積み、行の中は1行の横並びとして解決する。 */
function resolveRows(frame: FrameNode, rows: FrameNode[], measure?: LayoutMeasure): DocumentNode[] {
  const heights = rowHeights(rows, measure);
  const inner = frame.height - frame.padding.top - frame.padding.bottom;
  const free = inner - heights.reduce((sum, height) => sum + height, 0) - rowGapOf(frame) * Math.max(0, rows.length - 1);
  // 高さを「伸縮」にした子だけの行は、余った高さを分けて伸ばす。
  const stretched = rows.map((row) => row.gridRowHeight === undefined && row.children.every((child) => modeIn(child, "height", frame) === "fill"));
  const stretchCount = stretched.filter(Boolean).length;
  let top = 0;
  // 1行に収まるときに折り返さない並びと同じ位置になるよう、揃えは行のまとまり全体にも効かせる。
  const alignsRows = frame.layoutMode === "horizontal" && stretchCount === 0;
  if (alignsRows && frame.alignItems === "center") top = free / 2;
  else if (alignsRows && frame.alignItems === "end") top = free;
  const constraints = new Map(frame.children.map((child) => [child.id, child.widthConstraint]));
  return rows.flatMap((row, index) => {
    const height = heights[index] + (stretched[index] ? Math.max(0, free) / stretchCount : 0);
    const placed = resolveVisibleChildren({ ...row, height: height + frame.padding.top + frame.padding.bottom }, measure);
    const offset = top;
    top += height + rowGapOf(frame);
    return placed.map((child) => ({ ...child, y: child.y + offset, widthConstraint: constraints.get(child.id)! }));
  });
}

/** 行に並べた子を、列の中の `justifyContent` の位置へ移す。均等に配る相手がいないので、`space-between` は始点に置く。 */
function placeInColumns(frame: FrameNode, children: DocumentNode[], measure?: LayoutMeasure): DocumentNode[] {
  const widths = columnWidths(frame, measure);
  const lefts = widths.map((_, column) => frame.padding.left + widths.slice(0, column).reduce((sum, width) => sum + width + frame.gap, 0));
  return children.map((child, index) => {
    const column = index % widths.length;
    const free = widths[column] - child.width;
    let offset = 0;
    if (frame.justifyContent === "center") offset = free / 2;
    else if (frame.justifyContent === "end") offset = free;
    return { ...child, x: lefts[column] + offset };
  });
}

function resolveVisibleChildren(frame: FrameNode, measure?: LayoutMeasure): DocumentNode[] {
  const rows = rowsOf(frame, measure);
  if (rows) {
    const stacked = resolveRows(frame, rows, measure);
    return frame.layoutMode === "grid" ? placeInColumns(frame, stacked, measure) : stacked;
  }
  const horizontal = frame.layoutMode === "horizontal";
  const innerW = Math.max(0, frame.width - frame.padding.left - frame.padding.right);
  const innerH = Math.max(0, frame.height - frame.padding.top - frame.padding.bottom);
  const innerMain = horizontal ? innerW : innerH;
  const innerCross = horizontal ? innerH : innerW;
  const children = frame.children;
  const count = children.length;
  if (count === 0) return [];
  const gapSum = frame.gap * Math.max(0, count - 1);
  const widths = childWidths(frame, measure);

  // 2. 高さを解決する。hug は解決後の幅で折り返した内容の高さを使う。
  const naturalHeights = children.map((child, index) => naturalHeight(child, widths[index], frame, measure));
  const fills = children.map((child) => modeIn(child, "height", frame) === "fill");
  const heights = horizontal
    ? children.map((child, index) => clampTo(child, "height", fills[index] ? innerCross : naturalHeights[index]))
    : (() => {
      const extra = Math.max(0, innerMain - naturalHeights.reduce((sum, size) => sum + size, 0) - gapSum);
      const fillCount = fills.filter(Boolean).length;
      const fillHeight = fillCount > 0 ? extra / fillCount : 0;
      return children.map((child, index) => clampTo(child, "height", fills[index] ? fillHeight : naturalHeights[index]));
    })();

  // 縦並びで高さを伸ばした縦書きは、決まった高さで折り返した幅に直す。
  if (!horizontal) children.forEach((child, index) => {
    if (fills[index] && isVerticalText(child) && modeIn(child, "width", frame) === "hug") widths[index] = clampTo(child, "width", contentWidth({ ...child, height: heights[index] }, measure));
  });

  // 3. 主軸の位置を決める（justifyContent）。fill が余白を吸収するため、残りは固定・内容追従のみに生じる。
  const mainSizes = horizontal ? widths : heights;
  const free = Math.max(0, innerMain - mainSizes.reduce((sum, size) => sum + size, 0) - gapSum);
  let offset = 0;
  if (frame.justifyContent === "center") offset = free / 2;
  else if (frame.justifyContent === "end") offset = free;
  const spacing = frame.justifyContent === "space-between" && count > 1 ? free / (count - 1) : 0;

  // 主軸は始点側（横並びは左、縦並びは上）の余白から、交差軸も始点側の余白から測る。
  const mainStart = horizontal ? frame.padding.left : frame.padding.top;
  const crossStart = horizontal ? frame.padding.top : frame.padding.left;
  const resolved = children.map((child, index) => resolveNode({ ...child, width: widths[index], height: heights[index] }, measure));
  // 枠の高さまで伸ばす子は、そろえる余地がないので始点に置き、ほかの子の基準にもしない。
  const baselines = alignsBaseline(frame)
    ? resolved.map((child, index) => fills[index] ? null : baselineOf(child, measure)) : [];
  const lineBaseline = Math.max(0, ...baselines.map((baseline) => baseline ?? 0));
  let main = mainStart + offset;
  return resolved.map((child, index) => {
    const cross = horizontal ? heights[index] : widths[index];
    let crossPosition = crossStart;
    if (frame.alignItems === "center") crossPosition = crossStart + (innerCross - cross) / 2;
    else if (frame.alignItems === "end") crossPosition = crossStart + innerCross - cross;
    else if (typeof baselines[index] === "number") crossPosition = crossStart + lineBaseline - baselines[index];
    const positioned: DocumentNode = horizontal
      ? { ...child, x: main, y: crossPosition }
      : { ...child, x: crossPosition, y: main };
    main += mainSizes[index] + frame.gap + spacing;
    return positioned;
  });
}

/** 大きさが決まった要素の中（フレームの子）を解決する。 */
function resolveNode(node: DocumentNode, measure?: LayoutMeasure): DocumentNode {
  if (node.type !== "frame") return node;
  if (node.layoutMode === "none") {
    let changed = false;
    const children = node.children.map((child) => {
      const next = resolveFree(child, measure);
      if (next !== child) changed = true;
      return next;
    });
    return changed ? { ...node, children } : node;
  }
  return { ...node, children: resolveFrameChildren(node, measure) };
}

/** 自由配置の要素を、内容に合わせる向きの大きさを決めてから中まで解決する。 */
function resolveFree(node: DocumentNode, measure?: LayoutMeasure): DocumentNode {
  return resolveNode(sizeFreely(node, measure), measure);
}

/**
 * 文書全体の自動レイアウトを解決した文書を返す。入力の文書は変更しない。
 * `layoutMode: "none"` のフレームは子の座標を維持しつつ、内部の自動レイアウトは再帰的に解決する。
 * 自動レイアウトの外の要素も、幅・高さを `hug` にした向きは内容に合わせて測り直す（位置は保つ）。
 */
export function resolveDocumentLayout(document: Document, options: LayoutResolveOptions = {}): Document {
  const measure = options.measure;
  // 共通余白と変数の参照を、値に置き換えてから並べる。
  const concrete = resolveDocumentSpacing(resolveDocumentVariables(document));
  return { ...concrete, children: concrete.children.map((child) => resolveFree(child, measure)) };
}
