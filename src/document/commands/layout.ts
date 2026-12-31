import { Result } from "@praha/byethrow";

import { sameValue } from "@/document/sameValue.ts";
import { type Document, type FrameNode, type GridColumn, LAYOUT_ALIGNMENTS, LAYOUT_JUSTIFIES, LAYOUT_MODES, MAX_GRID_COLUMNS, type Padding, SIZE_MODES, type SizeConstraint } from "@/document/types.ts";
import { findNode, updateNode } from "@/document/commands/tree.ts";
import { isNonNegative, isPositive } from "@/document/numbers.ts";
import { resolvedGap, resolvedPadding } from "@/document/spacing.ts";
import { samePadding, toPadding } from "@/document/padding.ts";

/** 余白は全辺共通の数値か4辺で指定できる。 */
export type FrameLayoutPatch = Partial<Pick<FrameNode, "layoutMode" | "gap" | "layoutWrap" | "alignItems" | "justifyContent">> &
  { padding?: number | Padding; paddingRef?: string | null; gapRef?: string | null; rowGap?: number | null; gridColumns?: GridColumn[] | null; gridRowHeight?: number | null };
export type SizeConstraintPatch = Partial<SizeConstraint>;
export type SizeAxis = "width" | "height";

const LAYOUT_KEYS = ["layoutMode", "padding", "gap", "paddingRef", "gapRef", "layoutWrap", "rowGap", "gridColumns", "gridRowHeight", "alignItems", "justifyContent"] as const;

/** グリッドの列の指定が正しくなければ、その理由を返す。 */
function gridColumnsIssue(columns: unknown): string | null {
  if (!Array.isArray(columns) || columns.length === 0 || columns.length > MAX_GRID_COLUMNS) return `グリッドの列は 1〜${MAX_GRID_COLUMNS} 列で指定してください`;
  const valid = columns.every((column: GridColumn) => column && Object.keys(column).every((key) => key === "mode" || key === "size") &&
    (column.mode === "hug" ? !("size" in column) : (column.mode === "fill" && column.size === undefined) || ((column.mode === "fixed" || column.mode === "fill") && isPositive(column.size))));
  return valid ? null : "グリッドの列は、固定なら正の幅、割合なら正の割合で指定してください";
}

/** 並べ方の指定が正しくなければ、その理由を返す。 */
function frameLayoutIssue(document: Document, patch: FrameLayoutPatch): string | null {
  const keys = Object.keys(patch);
  if (keys.length === 0 || keys.some((key) => !(LAYOUT_KEYS as readonly string[]).includes(key))) return "変更するレイアウトを指定してください";
  if (patch.layoutMode !== undefined && !LAYOUT_MODES.includes(patch.layoutMode)) return "レイアウト方向が不正です";
  if (patch.padding !== undefined && toPadding(patch.padding) === null) return "余白は 0 以上の有限値（全辺共通）か、top・right・bottom・left の4辺で指定してください";
  if (patch.gap !== undefined && !isNonNegative(patch.gap)) return "間隔は 0 以上の有限値で指定してください";
  if (patch.layoutWrap !== undefined && typeof patch.layoutWrap !== "boolean") return "折り返しは true か false で指定してください";
  if (patch.rowGap !== undefined && patch.rowGap !== null && !isNonNegative(patch.rowGap)) return "行の間隔は 0 以上の有限値で指定してください";
  if (patch.gridColumns !== undefined && patch.gridColumns !== null) {
    const issue = gridColumnsIssue(patch.gridColumns);
    if (issue) return issue;
  }
  if (patch.gridRowHeight !== undefined && patch.gridRowHeight !== null && !isPositive(patch.gridRowHeight)) return "グリッドの行の高さは正の有限値で指定してください";
  for (const [value, ref] of [[patch.padding, patch.paddingRef], [patch.gap, patch.gapRef]]) {
    if (ref === undefined || ref === null) continue;
    if (value !== undefined) return "直接値と共通値を同時に指定できません";
    if (typeof ref !== "string" || !document.spacing.some((token) => token.id === ref)) return `余白値が見つかりません: ${ref}`;
  }
  if (patch.alignItems !== undefined && !LAYOUT_ALIGNMENTS.includes(patch.alignItems)) return "交差軸の整列が不正です";
  if (patch.justifyContent !== undefined && !LAYOUT_JUSTIFIES.includes(patch.justifyContent)) return "主軸の分配が不正です";
  return null;
}

/** 並べ方の指定をフレームに重ねる。直接値を指定すると共通値の参照を外し、参照だけを外すと（`null`）見えていた値を直接値として残す。 */
function withFrameLayout(document: Document, frame: FrameNode, patch: FrameLayoutPatch): FrameNode {
  const { paddingRef: previousPaddingRef, gapRef: previousGapRef, rowGap: previousRowGap, gridColumns: previousColumns, gridRowHeight: previousRowHeight, ...rest } = frame;
  const { paddingRef: _paddingRef, gapRef: _gapRef, rowGap: _rowGap, gridColumns: _gridColumns, gridRowHeight: _gridRowHeight, padding, ...values } = patch;
  const rowGap = patch.rowGap === null ? undefined : patch.rowGap ?? previousRowGap;
  const gridColumns = patch.gridColumns === null ? undefined : patch.gridColumns ?? previousColumns;
  const gridRowHeight = patch.gridRowHeight === null ? undefined : patch.gridRowHeight ?? previousRowHeight;
  const paddingRef = padding !== undefined || patch.paddingRef === null ? undefined : patch.paddingRef ?? previousPaddingRef;
  const gapRef = patch.gap !== undefined || patch.gapRef === null ? undefined : patch.gapRef ?? previousGapRef;
  return { ...rest, ...values, ...(padding === undefined ? {} : { padding: toPadding(padding)! }),
    ...(patch.paddingRef === null && padding === undefined ? { padding: resolvedPadding(document, frame) } : {}),
    ...(patch.gapRef === null && patch.gap === undefined ? { gap: resolvedGap(document, frame) } : {}),
    ...(paddingRef === undefined ? {} : { paddingRef }), ...(gapRef === undefined ? {} : { gapRef }), ...(rowGap === undefined ? {} : { rowGap }),
    ...(gridColumns === undefined ? {} : { gridColumns: structuredClone(gridColumns) }), ...(gridRowHeight === undefined ? {} : { gridRowHeight }) };
}

export function setFrameLayout(document: Document, id: string, patch: FrameLayoutPatch): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || node.type !== "frame") return Result.fail(new Error(`フレームが見つかりません: ${id}`));
  const issue = frameLayoutIssue(document, patch);
  if (issue) return Result.fail(new Error(issue));
  const keys = Object.keys(patch) as (keyof FrameLayoutPatch)[];
  return updateNode(document, id, (current) => {
    if (current.type !== "frame") return current;
    const next = withFrameLayout(document, current, patch);
    const changed = keys.some((key) => key === "padding" ? !samePadding(current.padding, next.padding) : !sameValue(current[key], next[key]));
    return changed ? next : current;
  });
}

/**
 * 幅か高さのサイズモードと最小・最大を変える。`shown` は利用者が見ていた解決後の大きさで、
 * 内容に合わせる・伸縮から固定へ切り替えるときは、見た目が跳ねないようその大きさを格納値にする。
 */
export function setNodeSizeConstraint(document: Document, id: string, axis: SizeAxis, patch: SizeConstraintPatch, shown?: { width: number; height: number }): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  if (axis !== "width" && axis !== "height") return Result.fail(new Error("サイズの軸が不正です"));
  const keys = Object.keys(patch);
  if (keys.length === 0 || keys.some((key) => !["mode", "min", "max"].includes(key))) return Result.fail(new Error("変更するサイズ制約を指定してください"));
  if (patch.mode !== undefined && !SIZE_MODES.includes(patch.mode)) return Result.fail(new Error("サイズモードが不正です"));
  if (patch.min !== undefined && !isPositive(patch.min)) return Result.fail(new Error("最小値は正の有限値で指定してください"));
  if (patch.max !== undefined && !isPositive(patch.max)) return Result.fail(new Error("最大値は正の有限値で指定してください"));
  const key = axis === "width" ? "widthConstraint" : "heightConstraint";
  const previous = node[key];
  // 最小・最大は、undefined を渡すと外し、渡さなければ前の値を残す。
  const { min, max } = { ...previous, ...patch };
  const next: SizeConstraint = {
    mode: patch.mode ?? previous.mode,
    ...(min === undefined ? {} : { min }),
    ...(max === undefined ? {} : { max }),
  };
  if (next.min !== undefined && next.max !== undefined && next.min > next.max) return Result.fail(new Error("最小値は最大値以下にしてください"));
  return updateNode(document, id, (current) => {
    const currentConstraint = current[key];
    const unchanged = currentConstraint.mode === next.mode && currentConstraint.min === next.min && currentConstraint.max === next.max;
    if (unchanged) return current;
    const keepSize = shown !== undefined && currentConstraint.mode !== "fixed" && next.mode === "fixed" && shown[axis] > 0;
    return { ...current, [key]: next, ...(keepSize ? { [axis]: shown[axis] } : {}) };
  });
}
