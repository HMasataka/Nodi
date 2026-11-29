import lucide from "@/document/icons/lucide.json";
import type { PathCommand } from "@/document/shapePath.ts";
import type { IconLibrary, IconNode } from "@/document/types.ts";

/** アイコン集の形の座標の大きさ（lucide は 24×24）。 */
export const ICON_VIEWBOX = 24;

// scripts/build-lucide-icons.ts が作るデータ。名前ごとに [線のパス, 塗るパス?]。パスは 24×24 の座標の M / L / C / Z だけ。
const LIBRARIES: Record<IconLibrary, { version: string; icons: Record<string, string[]> }> = { lucide };

export interface IconPaths {
  stroke: PathCommand[];
  fill: PathCommand[];
}

const cache = new Map<string, IconPaths>();

function parsePath(d: string): PathCommand[] {
  const commands: PathCommand[] = [];
  for (const [, letter, values] of d.matchAll(/([MLCZ])([^MLCZ]*)/g)) {
    const numbers = values.trim() === "" ? [] : values.trim().split(" ").map(Number);
    if (letter === "M") commands.push({ kind: "move", x: numbers[0], y: numbers[1] });
    else if (letter === "L") commands.push({ kind: "line", x: numbers[0], y: numbers[1] });
    else if (letter === "C") commands.push({ kind: "cubic", x1: numbers[0], y1: numbers[1], x2: numbers[2], y2: numbers[3], x: numbers[4], y: numbers[5] });
    else commands.push({ kind: "close" });
  }
  return commands;
}

/** アイコン集の版。 */
export function iconLibraryVersion(library: IconLibrary): string {
  return LIBRARIES[library].version;
}

/** アイコン集にその名前のアイコンがあるか。 */
export function hasIcon(library: IconLibrary, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(LIBRARIES[library].icons, name);
}

/** アイコン集のすべての名前（名前順）。 */
export function iconNames(library: IconLibrary): string[] {
  return Object.keys(LIBRARIES[library].icons);
}

/** 名前に `query` の語をすべて含むアイコンを、名前の先頭で一致するものから順に返す。 */
export function searchIcons(library: IconLibrary, query: string, limit = 50): string[] {
  const words = query.trim().toLowerCase().split(/[\s-]+/).filter((word) => word.length > 0);
  const matches = iconNames(library).filter((name) => words.every((word) => name.includes(word)));
  const first = words[0] ?? "";
  const rank = (name: string) => name === first ? 0 : name.startsWith(first) ? 1 : 2;
  return matches.sort((a, b) => rank(a) - rank(b) || a.length - b.length || a.localeCompare(b)).slice(0, limit);
}

/** アイコンの形（24×24 の座標）。名前がなければ undefined。 */
export function iconPaths(library: IconLibrary, name: string): IconPaths | undefined {
  if (!hasIcon(library, name)) return undefined;
  const key = `${library}/${name}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const [stroke, fill] = LIBRARIES[library].icons[name];
  const paths = { stroke: parsePath(stroke), fill: fill === undefined ? [] : parsePath(fill) };
  cache.set(key, paths);
  return paths;
}

export interface IconShape {
  stroke: PathCommand[];
  fill: PathCommand[];
  /** 要素の座標での線の太さ。 */
  strokeWidth: number;
}

function scalePath(commands: PathCommand[], scale: number, offsetX: number, offsetY: number): PathCommand[] {
  const x = (value: number) => offsetX + value * scale;
  const y = (value: number) => offsetY + value * scale;
  return commands.map((command) => {
    switch (command.kind) {
      case "move":
      case "line": return { kind: command.kind, x: x(command.x), y: y(command.y) };
      case "cubic": return { kind: "cubic", x1: x(command.x1), y1: y(command.y1), x2: x(command.x2), y2: y(command.y2), x: x(command.x), y: y(command.y) };
      default: return command;
    }
  });
}

/**
 * 編集画面と PNG が共用するアイコンの形。幅と高さに収まるよう縦横比を保って拡大し、中央に置く（SVG の viewBox と同じ）。
 * 線の太さも同じ割合で太くする。名前がなければ undefined（検証済み文書では発生しない）。
 */
export function iconShape(node: Pick<IconNode, "library" | "icon" | "width" | "height" | "style">): IconShape | undefined {
  const paths = iconPaths(node.library, node.icon);
  if (!paths) return undefined;
  const scale = Math.min(node.width, node.height) / ICON_VIEWBOX;
  const offsetX = (node.width - ICON_VIEWBOX * scale) / 2;
  const offsetY = (node.height - ICON_VIEWBOX * scale) / 2;
  return { stroke: scalePath(paths.stroke, scale, offsetX, offsetY), fill: scalePath(paths.fill, scale, offsetX, offsetY), strokeWidth: node.style.strokeWidth * scale };
}
