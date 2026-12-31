import { mapDocumentOverrides } from "@/document/overrides.ts";
import { mapPreserving } from "@/document/documentNodes.ts";
import { OVERRIDE_PATH_SEPARATOR } from "@/document/overridePath.ts";
import { childNodes, mapChildGroups, type TreeNode } from "@/document/childGroups.ts";
import type { ComponentVariant, Document, DocumentNode, InteractionAction, Interactions } from "@/document/types.ts";
import { findVariant, variantValuesText } from "@/document/instances.ts";

/** 指定を付けた要素の種類と、その要素で状態を切り替えられるコンポーネントの ID（なければ undefined）。 */
export interface InteractionPlace { type: DocumentNode["type"]; componentId: string | undefined }

/** 文書に置いた要素の場所。状態を切り替えられるのはインスタンスだけ。 */
export function placedInteraction<N extends TreeNode<N>>(node: N): InteractionPlace {
  return { type: node.type, componentId: node.type === "instance" ? node.componentRef : undefined };
}

/**
 * コンポーネントの定義の中の要素（slot に差し替えた中身を除く）の場所を ID で引く表。定義の中の ID は全コンポーネントを通して重ならない。
 * 入れ子のインスタンスはそのインスタンス自身の、それ以外の要素は自分が属するコンポーネントの状態を切り替える。
 */
export function definitionInteractionPlaces<N extends TreeNode<N>>(components: readonly { id: string; node: N }[]): Map<string, InteractionPlace> {
  const places = new Map<string, InteractionPlace>();
  const visit = (node: N, componentId: string) => {
    places.set(node.id, { type: node.type, componentId: node.type === "instance" ? node.componentRef : componentId });
    if (node.type === "frame") for (const child of node.children) visit(child, componentId);
  };
  for (const component of components) visit(component.node, component.id);
  return places;
}

/** 行き先にできるフレームの ID。コンポーネントの定義の中のフレームは画面に置かれていないので、行き先にできない。 */
export function destinationFrameIds<N extends TreeNode<N>>(children: readonly N[]): Set<string> {
  const ids = new Set<string>();
  const visit = (node: N) => {
    if (node.type === "frame") ids.add(node.id);
    childNodes(node).forEach(visit);
  };
  children.forEach(visit);
  return ids;
}

/** 指定が指す先がなければ、その理由を返す。 */
export function interactionIssue(action: InteractionAction, place: InteractionPlace, frameIds: ReadonlySet<string>,
  components: readonly { id: string; variants?: Pick<ComponentVariant, "values">[] }[]): string | null {
  switch (action.type) {
    case "back": return null;
    case "navigate": return frameIds.has(action.frameId) ? null : `行き先のフレームが見つかりません: ${action.frameId}`;
    case "none": return place.type === "instance" ? null : "none はインスタンスにだけ指定できます";
    case "variant": {
      if (place.componentId === undefined) return "状態を切り替えられるのは、インスタンスとコンポーネントの定義の中の要素だけです";
      const variants = components.find((component) => component.id === place.componentId)?.variants;
      return variants && findVariant(variants, action.values) ? null : `組み合わせが見つかりません: ${variantValuesText(action.values)}`;
    }
  }
}

/** 文書のすべての要素・上書き・組み合わせの差分の指定に `map` を適用する。`undefined` を返した指定は外す。変更がなければ入力と同じ参照を返す。 */
export function mapInteractions(document: Document, map: (action: InteractionAction, place: InteractionPlace) => InteractionAction | undefined): Document {
  const places = definitionInteractionPlaces(document.components);
  // 上書きの `null`（定義の指定を外す）は、指す先を持たないのでそのまま残す。
  const mapOwner = <T extends { interactions?: unknown }>(owner: T, place: InteractionPlace): T => {
    if (!owner.interactions) return owner;
    const entries = Object.entries(owner.interactions as Record<string, InteractionAction | null>);
    const next = entries.map(([trigger, action]) => [trigger, action && map(action, place)] as const);
    if (next.every(([, action], index) => action === entries[index][1])) return owner;
    const { interactions: _previous, ...rest } = owner;
    const kept = next.filter(([, action]) => action !== undefined);
    return (kept.length === 0 ? rest : { ...rest, interactions: Object.fromEntries(kept) as Interactions }) as T;
  };
  const mapNode = (node: DocumentNode, inDefinition: boolean): DocumentNode =>
    mapChildGroups(mapOwner(node, (inDefinition ? places.get(node.id) : undefined) ?? placedInteraction(node)),
      (nodes) => mapPreserving(nodes, (child) => mapNode(child, inDefinition && node.type === "frame")));
  const children = mapPreserving(document.children, (node) => mapNode(node, false));
  const components = mapPreserving(document.components, (component) => {
    const node = mapNode(component.node, true);
    return node === component.node ? component : { ...component, node };
  });
  const mapped = children === document.children && components === document.components ? document : { ...document, children, components };
  return mapDocumentOverrides(mapped, (override, { key }) => {
    const place = places.get(key.split(OVERRIDE_PATH_SEPARATOR).pop()!);
    return place ? mapOwner(override, place) : override;
  });
}

/** 指す先のフレームや組み合わせがなくなった指定を外す。外すものがなければ同じ文書を返す。 */
export function pruneInteractions(document: Document): Document {
  const frameIds = destinationFrameIds(document.children);
  return mapInteractions(document, (action, place) => interactionIssue(action, place, frameIds, document.components) ? undefined : action);
}
