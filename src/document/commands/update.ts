import { canBlurBackdrop } from "@/document/backdrop.ts";
import { isMaskable } from "@/document/masks.ts";
import { Result } from "@praha/byethrow";

import { childNodes } from "@/document/childGroups.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { sameValue } from "@/document/sameValue.ts";
import { BLEND_MODES, type BlendMode, type Document, type DocumentNode, type Geometry, type Grain, type Interactions, MAX_GRAIN_SIZE, MIN_GRAIN_SIZE, PINNED_EDGES, type PinnedEdge, type Shadow, SHADOW_KINDS } from "@/document/types.ts";
import { destinationFrameIds, interactionIssue, placedInteraction } from "@/document/interactions.ts";
import { findNode, placeNodes, updateNode } from "@/document/commands/tree.ts";
import { IDENTITY_TRANSFORM, invertTransform, isSkewAngle, normalizeRotation, skewAttributes, transformVector } from "@/document/transform.ts";
import { isNonNegative, isRatio } from "@/document/numbers.ts";
import { listLocatedNodes, locateSelection, sameGeometry } from "@/document/geometry.ts";
import { paletteReferenceIssue, validColor } from "@/document/colorRef.ts";
import { validateGeometry, validateName } from "@/document/commands/validation.ts";

// 選んだ要素のうち、祖先が選ばれていないもの。
export function selectionRoots(nodes: DocumentNode[], selected: ReadonlySet<string>): DocumentNode[] {
  return nodes.flatMap((node) => selected.has(node.id) ? [node] : selectionRoots(childNodes(node), selected));
}

/** 選んだ要素（slot に入れた要素を含む）を、文書の座標で同じ量だけ動かす。親も選ばれている要素は、親と一緒に動くので位置を変えない。 */
export function moveNodes(document: Document, ids: string[], dx: number, dy: number): Result.Result<Document, Error> {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return Result.fail(new Error("移動量は有限の数値で指定してください"));
  const selected = new Set(ids);
  if (selected.size === 0) return Result.fail(new Error("移動する要素を指定してください"));
  for (const id of selected) {
    const node = findNode(document, id);
    if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  }
  if (dx === 0 && dy === 0) return Result.succeed(document);
  const roots = selectionRoots(document.children, selected);
  const parents = new Map(locateSelection(document, selected).map(({ node, parent }) => [node.id, parent]));
  // slot の中身の親は定義の slot のフレームなので、向きはインスタンスを解決した文書で調べる。
  if (roots.some((node) => !parents.has(node.id))) {
    for (const { node, parent } of listLocatedNodes(resolveDocumentInstances(document))) if (!parents.has(node.id)) parents.set(node.id, parent);
  }
  const positions = new Map(roots.map((node) => {
    const delta = transformVector(invertTransform(parents.get(node.id) ?? IDENTITY_TRANSFORM), { x: dx, y: dy });
    return [node.id, { x: node.x + delta.x, y: node.y + delta.y }] as const;
  }));
  if ([...positions.values()].some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return Result.fail(new Error("移動後の座標が不正です"));
  return Result.succeed(placeNodes(document, positions));
}

export function renameNode(document: Document, id: string, name: string): Result.Result<Document, Error> {
  const validated = validateName(name);
  if (Result.isFailure(validated)) return validated;
  return updateNode(document, id, (node) => node.name === name ? node : { ...node, name });
}

export function moveNode(document: Document, id: string, x: number, y: number): Result.Result<Document, Error> {
  if (![x, y].every(Number.isFinite)) {
    return Result.fail(new Error("座標は有限の数値で指定してください"));
  }
  return updateNode(document, id, (node) => node.x === x && node.y === y ? node : { ...node, x, y });
}

/**
 * 要素の位置と大きさを変える。`shown` は利用者が見ていた位置と大きさ（内容に合わせた解決後の値）で、省略時は格納値。
 * `shown` から変えなかった向きは格納値を保ち、変えた向きが内容に合わせる（`hug`）なら固定に切り替える（変更を黙って捨てない）。
 */
export function setNodeGeometry(
  document: Document,
  id: string,
  geometry: Geometry,
  shown?: Geometry,
): Result.Result<Document, Error> {
  const validated = validateGeometry(geometry);
  if (Result.isFailure(validated)) return validated;
  return updateNode(document, id, (node) => {
    const base = shown ?? node;
    const widthChanged = geometry.width !== base.width;
    const heightChanged = geometry.height !== base.height;
    const width = widthChanged ? geometry.width : node.width;
    const height = heightChanged ? geometry.height : node.height;
    const widthConstraint = widthChanged && node.widthConstraint.mode === "hug" ? { ...node.widthConstraint, mode: "fixed" as const } : node.widthConstraint;
    const heightConstraint = heightChanged && node.heightConstraint.mode === "hug" ? { ...node.heightConstraint, mode: "fixed" as const } : node.heightConstraint;
    const next = { x: geometry.x, y: geometry.y, width, height };
    const sameConstraints = widthConstraint === node.widthConstraint && heightConstraint === node.heightConstraint;
    if (sameGeometry(node, next) && sameConstraints) return node;
    return { ...node, ...next, widthConstraint, heightConstraint };
  });
}

export function setRotation(document: Document, id: string, rotation: number): Result.Result<Document, Error> {
  if (!Number.isFinite(rotation)) return Result.fail(new Error("回転角は有限の数値で指定してください"));
  const normalized = normalizeRotation(rotation);
  return updateNode(document, id, (node) => node.rotation === normalized ? node : { ...node, rotation: normalized });
}

/** 横（skewX）・縦（skewY）の傾斜を度で指定する。0 で外し、指定しなかった向きは変えない。メモは傾けられない。 */
export interface SkewPatch { skewX?: number; skewY?: number }
export function setSkew(document: Document, id: string, patch: SkewPatch): Result.Result<Document, Error> {
  const angles = [patch.skewX, patch.skewY].filter((angle) => angle !== undefined);
  if (angles.length === 0) return Result.fail(new Error("skewX か skewY を指定してください"));
  if (!angles.every(isSkewAngle)) return Result.fail(new Error("傾斜は -90 より大きく 90 より小さい角度で指定してください"));
  const node = findNode(document, id);
  if (node?.type === "note") return Result.fail(new Error("メモは傾けられません"));
  return updateNode(document, id, (current) => {
    const { skewX = 0, skewY = 0, ...rest } = current;
    const next = { skewX: patch.skewX ?? skewX, skewY: patch.skewY ?? skewY };
    return next.skewX === skewX && next.skewY === skewY ? current : { ...rest, ...skewAttributes(next.skewX, next.skewY) } as DocumentNode;
  });
}

export interface FlipPatch { flipX?: boolean; flipY?: boolean }
export type FlipAxis = "x" | "y";

// 反転していない向きは属性ごと外し、保存形式と同じ形（true だけを持つ）にそろえる。
function withFlip<T extends DocumentNode>(node: T, flipX: boolean, flipY: boolean): T {
  if (Boolean(node.flipX) === flipX && Boolean(node.flipY) === flipY) return node;
  const next = { ...node };
  delete next.flipX;
  delete next.flipY;
  return { ...next, ...(flipX ? { flipX: true as const } : {}), ...(flipY ? { flipY: true as const } : {}) };
}

/** 左右（flipX）・上下（flipY）の反転を指定する。指定しなかった向きは変えない。メモは反転できない。 */
export function setFlip(document: Document, id: string, patch: FlipPatch): Result.Result<Document, Error> {
  if (patch.flipX === undefined && patch.flipY === undefined) return Result.fail(new Error("flipX か flipY を指定してください"));
  for (const value of [patch.flipX, patch.flipY]) {
    if (value !== undefined && typeof value !== "boolean") return Result.fail(new Error("反転は true か false で指定してください"));
  }
  const node = findNode(document, id);
  if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  if (node.type === "note") return Result.fail(new Error("メモは反転できません"));
  return updateNode(document, id, (current) => withFlip(current, patch.flipX ?? Boolean(current.flipX), patch.flipY ?? Boolean(current.flipY)));
}

/**
 * 選んだ要素を、それぞれの中心で左右（x）か上下（y）に裏返す。要素ごとに今の向きを反対にする。
 * 1回の文書の変更にまとめるので、Undo 1回で戻る。メモを含むときは何も変えない。
 */
export function toggleFlip(document: Document, ids: string[], axis: FlipAxis): Result.Result<Document, Error> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return Result.fail(new Error("反転する要素を指定してください"));
  let current = document;
  for (const id of unique) {
    const node = findNode(current, id);
    if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    const next = setFlip(current, id, axis === "x" ? { flipX: !node.flipX } : { flipY: !node.flipY });
    if (Result.isFailure(next)) return next;
    current = next.value;
  }
  return Result.succeed(current);
}

export function setOpacity(document: Document, id: string, opacity: number): Result.Result<Document, Error> {
  if (!isRatio(opacity)) {
    return Result.fail(new Error("不透明度は 0 から 1 の有限値で指定してください"));
  }
  return updateNode(document, id, (node) => node.opacity === opacity ? node : { ...node, opacity });
}

export function setVisible(document: Document, id: string, visible: boolean): Result.Result<Document, Error> {
  if (typeof visible !== "boolean") return Result.fail(new Error("表示は true か false で指定してください"));
  return updateNode(document, id, (node) => node.visible === visible ? node : { ...node, visible });
}

/**
 * 要素の注記を付け替える。null で外す。注記は空でない文字列で、空文字では外さない（外すときは null を渡す）。
 * メモはそれ自体が注記の役割を持つので、注記を付けられない。
 */
export function setAnnotation(document: Document, id: string, annotation: string | null): Result.Result<Document, Error> {
  if (annotation !== null && (typeof annotation !== "string" || annotation.length === 0)) return Result.fail(new Error("注記は空でない文字列か null で指定してください"));
  const node = findNode(document, id);
  if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
  if (node.type === "note") return Result.fail(new Error("メモには注記を付けられません"));
  return updateNode(document, id, (current) => {
    if ((current.annotation ?? null) === annotation) return current;
    const { annotation: _previous, ...rest } = current;
    return annotation === null ? rest : { ...rest, annotation };
  });
}

/** 変えるきっかけだけを渡す。null で指定を外す。 */
export type InteractionsPatch = { [Trigger in keyof Interactions]?: Interactions[Trigger] | null };

/** 操作で起きることを変える。指す先があるかは確かめないので、画面で選んだものか、別に確かめるものだけを渡す。 */
export function changeInteractions(document: Document, id: string, patch: InteractionsPatch): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (node?.type === "note") return Result.fail(new Error("メモには操作を付けられません"));
  return updateNode(document, id, (current) => {
    const { interactions, ...rest } = current;
    const next = Object.fromEntries(Object.entries({ ...interactions, ...patch }).filter(([, action]) => action)) as Interactions;
    if (sameValue(next, interactions ?? {})) return current;
    return Object.keys(next).length === 0 ? rest : { ...rest, interactions: next };
  });
}

/** 操作で起きることを変える。ない画面や組み合わせを指すと失敗する。 */
export function setInteractions(document: Document, id: string, patch: InteractionsPatch): Result.Result<Document, Error> {
  const changed = changeInteractions(document, id, patch);
  if (Result.isFailure(changed)) return changed;
  const node = findNode(document, id)!;
  const frameIds = destinationFrameIds(document.children);
  for (const action of Object.values(patch)) {
    const issue = action && interactionIssue(action, placedInteraction(node), frameIds, document.components);
    if (issue) return Result.fail(new Error(issue));
  }
  return changed;
}

/**
 * 選んだ要素の表示をまとめて切り換える。1つでも表示中なら全部を隠し、全部が隠れていれば全部を表示する。
 * 1回の文書の変更にまとめるので、Undo 1回で戻る。
 */
export function toggleVisibility(document: Document, ids: string[]): Result.Result<Document, Error> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return Result.fail(new Error("表示を切り換える要素を指定してください"));
  const nodes = unique.map((id) => findNode(document, id));
  const missing = unique.find((_, index) => !nodes[index]);
  if (missing !== undefined) return Result.fail(new Error(`要素が見つかりません: ${missing}`));
  const visible = !nodes.some((node) => node!.visible);
  let current = document;
  for (const node of nodes) {
    const next = setVisible(current, node!.id, visible);
    if (Result.isFailure(next)) return next;
    current = next.value;
  }
  return Result.succeed(current);
}

export type LayoutPositioning = "auto" | "absolute";

/**
 * 自動レイアウトの中で並びに従う（auto）か、並びから外して絶対位置に置く（absolute）かを変える。
 * `shown` は見ていた解決後の位置と大きさで、絶対位置にするときはそこへ置いて見た目を跳ねさせない（内容に合わせる向きの大きさは除く）。
 */
export function setLayoutPositioning(document: Document, id: string, positioning: LayoutPositioning, shown?: Geometry): Result.Result<Document, Error> {
  if (positioning !== "auto" && positioning !== "absolute") return Result.fail(new Error("配置は auto か absolute で指定してください"));
  return updateNode(document, id, (node) => {
    if ((node.layoutPositioning ?? "auto") === positioning) return node;
    if (positioning === "auto") {
      const { layoutPositioning: _removed, ...rest } = node;
      return rest as typeof node;
    }
    const placed = shown ? {
      x: shown.x, y: shown.y,
      ...(node.widthConstraint.mode === "hug" ? {} : { width: shown.width }),
      ...(node.heightConstraint.mode === "hug" ? {} : { height: shown.height }),
    } : {};
    return { ...node, ...placed, layoutPositioning: "absolute" as const };
  });
}

/** プレビューでスクロールしても画面の端からの距離を保つようにする。null で外す。固定できるのは、最上位のフレームの直接の子だけ。 */
export function setPinnedEdge(document: Document, id: string, edge: PinnedEdge | null): Result.Result<Document, Error> {
  if (edge !== null && !PINNED_EDGES.includes(edge)) return Result.fail(new Error("固定する端は top か bottom で指定してください"));
  if (edge !== null && findNode(document, id) && !isScreenChild(document, id)) return Result.fail(new Error("画面に固定できるのは、最上位のフレームの直接の子だけです"));
  return updateNode(document, id, (node) => {
    if ((node.pinnedEdge ?? null) === edge) return node;
    const { pinnedEdge: _removed, ...rest } = node;
    return (edge === null ? rest : { ...rest, pinnedEdge: edge }) as typeof node;
  });
}

/** 最上位のフレームの直接の子か。 */
export function isScreenChild(document: Document, id: string): boolean {
  return document.children.some((screen) => screen.type === "frame" && screen.children.some((child) => child.id === id));
}

/** 下の色との混ぜ方を変える。normal は混ぜずに重ねる。 */
export function setBlendMode(document: Document, id: string, mode: BlendMode | "normal"): Result.Result<Document, Error> {
  if (mode !== "normal" && !BLEND_MODES.includes(mode)) return Result.fail(new Error(`描画モードは normal・${BLEND_MODES.join("・")} で指定してください`));
  return updateNode(document, id, (node) => {
    if ((node.blendMode ?? "normal") === mode) return node;
    const { blendMode: _removed, ...rest } = node;
    return (mode === "normal" ? rest : { ...rest, blendMode: mode }) as typeof node;
  });
}

/** 影が正しくなければ、その理由を返す。 */
export function shadowIssue(shadow: unknown): string | null {
  if (!shadow || typeof shadow !== "object" || Array.isArray(shadow)) return "影はオブジェクトで指定してください";
  const value = shadow as Record<string, unknown>;
  if (Object.keys(value).sort().join() !== "blur,color,kind,offsetX,offsetY,spread") return "影は kind・color・offsetX・offsetY・blur・spread で指定してください";
  if (!SHADOW_KINDS.includes(value.kind as never)) return "影の種類は outer か inner で指定してください";
  if (!validColor(value.color)) return "影の色は #RRGGBB または #RRGGBBAA 形式、またはパレット参照で指定してください";
  const finite = (key: string) => typeof value[key] === "number" && Number.isFinite(value[key]);
  if (!finite("offsetX") || !finite("offsetY") || !finite("spread")) return "影の位置と広がりは有限値で指定してください";
  if (!isNonNegative(value.blur)) return "影のぼかしは 0 以上の有限値で指定してください";
  return null;
}

/** 影をまとめて置き換える。前のものほど上に描く。空の配列で影をなくす。 */
export function setShadows(document: Document, id: string, shadows: Shadow[]): Result.Result<Document, Error> {
  if (!Array.isArray(shadows)) return Result.fail(new Error("影は配列で指定してください"));
  const current = findNode(document, id);
  for (const [index, shadow] of shadows.entries()) {
    const issue = shadowIssue(shadow) ?? paletteReferenceIssue(document, shadow, current);
    if (issue) return Result.fail(new Error(`${index + 1} 番目の影: ${issue}`));
  }
  const next = shadows.map(({ kind, color, offsetX, offsetY, blur, spread }) => ({ kind, color, offsetX, offsetY, blur, spread }));
  return updateNode(document, id, (node) => sameValue(node.shadows, next) ? node : { ...node, shadows: next });
}

export function setBlur(document: Document, id: string, blur: number): Result.Result<Document, Error> {
  if (!isNonNegative(blur)) return Result.fail(new Error("ぼかし量は 0 以上の有限値で指定してください"));
  return updateNode(document, id, (node) => node.blur === blur ? node : { ...node, blur });
}

/** 要素の後ろに描いたものを、塗りの形の中だけぼかす。0 で外す。 */
export function setBackdropBlur(document: Document, id: string, blur: number): Result.Result<Document, Error> {
  if (!isNonNegative(blur)) return Result.fail(new Error("背景ぼかしの量は 0 以上の有限値で指定してください"));
  const target = findNode(document, id);
  if (target && !canBlurBackdrop(target)) return Result.fail(new Error(`背景をぼかせるのは、フレーム・矩形・楕円・パスだけです: ${id}`));
  return updateNode(document, id, (node) => {
    if (!canBlurBackdrop(node) || (node.backdropBlur ?? 0) === blur) return node;
    const { backdropBlur: _removed, ...rest } = node;
    return blur === 0 ? rest : { ...rest, backdropBlur: blur };
  });
}

export interface BlurPatch { blur?: number; backdropBlur?: number }

/** 全体と背景のぼかしを、1回の編集で変える。 */
export function setBlurs(document: Document, id: string, { blur, backdropBlur }: BlurPatch): Result.Result<Document, Error> {
  const blurred = blur === undefined ? Result.succeed(document) : setBlur(document, id, blur);
  if (Result.isFailure(blurred) || backdropBlur === undefined) return blurred;
  return setBackdropBlur(blurred.value, id, backdropBlur);
}

/** 明暗の細かい粒を付ける。null で外す。 */
export function setGrain(document: Document, id: string, grain: Grain | null): Result.Result<Document, Error> {
  if (grain !== null && !(Number.isFinite(grain.size) && grain.size >= MIN_GRAIN_SIZE && grain.size <= MAX_GRAIN_SIZE)) return Result.fail(new Error(`ノイズの粒の大きさは ${MIN_GRAIN_SIZE}〜${MAX_GRAIN_SIZE}px で指定してください`));
  if (grain !== null && !(Number.isFinite(grain.amount) && grain.amount > 0 && grain.amount <= 1)) return Result.fail(new Error("ノイズの濃さは 0 より大きく 1 以下で指定してください"));
  return updateNode(document, id, (node) => {
    if (sameValue(node.grain ?? null, grain)) return node;
    const { grain: _removed, ...rest } = node;
    return (grain === null ? rest : { ...rest, grain: { size: grain.size, amount: grain.amount } }) as typeof node;
  });
}

export function setMask(document: Document, id: string, isMask: boolean): Result.Result<Document, Error> {
  const node = findNode(document, id);
  if (!node || !isMaskable(node)) return Result.fail(new Error(`マスクにできる要素が見つかりません: ${id}`));
  if (typeof isMask !== "boolean") return Result.fail(new Error("マスクの指定が不正です"));
  return updateNode(document, id, (current) => {
    if (!isMaskable(current) || (current.isMask ?? false) === isMask) return current;
    if (current.type === "rectangle" || current.type === "ellipse") return { ...current, isMask };
    const { isMask: _removed, ...rest } = current;
    return isMask ? { ...current, isMask } : rest;
  });
}
