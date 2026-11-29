import { iconShape } from "@/document/iconLibrary.ts";
import { pathToString } from "@/document/shapePath.ts";

// アイコン集（lucide）のアイコンを、文字色で 16px 角に描く。選択肢・アイコンの欄・レイヤーの印で使う。
export function LucideGlyph({ name, size = 16, className }: { name: string; size?: number; className?: string }) {
  const shape = iconShape({ library: "lucide", icon: name, width: size, height: size, style: { color: "#000000", strokeWidth: 2 } });
  return <svg className={className ? `icon ${className}` : "icon"} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
    {shape && <path d={pathToString(shape.stroke)} fill="none" stroke="currentColor" strokeWidth={shape.strokeWidth} strokeLinecap="round" strokeLinejoin="round" />}
    {shape && shape.fill.length > 0 && <path d={pathToString(shape.fill)} fill="currentColor" />}
  </svg>;
}
