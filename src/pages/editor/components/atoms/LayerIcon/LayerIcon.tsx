import type { DocumentNode } from "@/document/types";
import { Icon, type IconName } from "@/pages/editor/components/atoms/Icon";

const layerIcons: Record<DocumentNode["type"], IconName> = {
  frame: "frame",
  rectangle: "rectangle",
  ellipse: "ellipse",
  path: "pen",
  text: "text",
  image: "image",
  // 専用の印は #416 で決める。それまでは画像と同じ印にする。
  icon: "image",
  instance: "component",
  note: "note",
};

export function LayerIcon({ type }: { type: DocumentNode["type"] }) {
  return <Icon name={layerIcons[type]} className="layer-icon" />;
}
