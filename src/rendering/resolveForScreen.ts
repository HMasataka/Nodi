import type { Document } from "@/document/types.ts";
import { measureNode } from "@/rendering/measure.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import { resolveDocumentInstances, type SwitchedVariants } from "@/document/instances.ts";

/** 画面に出す文書。`switched` はプレビューで切り替えた状態。インスタンス・変数・自動レイアウトを、画面と同じ文字の寸法で解決する。画面の座標はこの文書から求める。 */
export function resolveForScreen(document: Document, switched?: SwitchedVariants): Document {
  return resolveDocumentLayout(resolveDocumentInstances(document, switched), { measure: measureNode });
}
