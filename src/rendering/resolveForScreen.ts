import type { Document } from "@/document/types.ts";
import { measureNode } from "@/rendering/measure.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";

/** 画面に出す文書。インスタンス・変数・自動レイアウトを、画面と同じ文字の寸法で解決する。画面の座標はこの文書から求める。 */
export function resolveForScreen(document: Document): Document {
  return resolveDocumentLayout(resolveDocumentInstances(document), { measure: measureNode });
}
