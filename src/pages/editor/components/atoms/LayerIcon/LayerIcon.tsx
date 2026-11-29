import type { DocumentNode } from "@/document/types";
import { LucideGlyph } from "@/pages/editor/components/atoms/LucideGlyph";
import { Icon, type IconName } from "@/pages/editor/components/atoms/Icon";

const layerIcons: Record<DocumentNode["type"], IconName> = {
  frame: "frame",
  rectangle: "rectangle",
  ellipse: "ellipse",
  path: "pen",
  text: "text",
  image: "image",
  // アイコン要素は、名前を渡せばそのアイコン自体を印にする（LayerIcon の icon）。
  icon: "star",
  instance: "component",
  note: "note",
};

export function LayerIcon({ type, icon }: { type: DocumentNode["type"]; icon?: string }) {
  if (type === "icon" && icon) return <LucideGlyph name={icon} className="layer-icon" />;
  return <Icon name={layerIcons[type]} className="layer-icon" />;
}
