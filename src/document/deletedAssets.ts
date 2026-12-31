import type { Document } from "@/document/types.ts";
import { documentNodes } from "@/document/documentNodes.ts";
import { documentOverrides } from "@/document/overrides.ts";
import { mapDocumentColors } from "@/document/colorRef.ts";

/** 使われている間だけ文書に残す、削除済みの色や変数を除く。 */
export function activeAssets<T extends { deleted?: true }>(items: readonly T[] | undefined): T[] {
  return (items ?? []).filter((item) => !item.deleted);
}

/** ID から色や変数を探す。削除済みのものは、ないものとして扱う。 */
export function findActiveAsset<T extends { id: string; deleted?: true }>(items: readonly T[] | undefined, id: string): T | undefined {
  return items?.find((item) => item.id === id && !item.deleted);
}

function usedPaletteIds(document: Document): Set<string> {
  const ids = new Set<string>();
  mapDocumentColors(document, (color) => { if (typeof color !== "string") ids.add(color.id); return color; });
  return ids;
}

function usedVariableIds(document: Document): Set<unknown> {
  const refs = [...documentNodes(document).map((node) => node.variableRefs), ...documentOverrides(document).map(({ override }) => override.variableRefs), ...(document.textStyles ?? []).map((style) => style.variableRefs)];
  return new Set(refs.flatMap((ref) => Object.values(ref ?? {})));
}

/** どこからも使われなくなった削除済みの色と変数を、文書から外す。外すものがなければ同じ文書を返す。 */
export function pruneDeletedAssets(document: Document): Document {
  let next = document;
  if (document.palette.some((item) => item.deleted)) {
    const used = usedPaletteIds(document);
    const palette = document.palette.filter((item) => !item.deleted || used.has(item.id));
    if (palette.length < document.palette.length) next = { ...next, palette };
  }
  if (document.variables?.some((item) => item.deleted)) {
    const used = usedVariableIds(document);
    const variables = document.variables.filter((item) => !item.deleted || used.has(item.id));
    const { variables: _removed, ...rest } = next;
    if (variables.length < document.variables.length) next = variables.length === 0 ? rest : { ...rest, variables };
  }
  return next;
}
