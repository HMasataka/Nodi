import type { SVGProps } from "react";

import { type IconPoint, iconPoints } from "@/pages/editor/components/atoms/Icon/iconPoints.ts";

export type IconName = keyof typeof iconPoints;
/** @internal */
export const ICON_NAMES = Object.keys(iconPoints) as IconName[];

const ICON_SIZE = 16;
const round = (value: number) => Math.round(value * ICON_SIZE * 100) / 100;

/** @internal */
export function iconPathData(name: IconName): string {
  let move = true;
  const commands: string[] = [];
  for (const point of iconPoints[name] as readonly IconPoint[]) {
    if (point === null) { move = true; continue; }
    if (point === "close") { commands.push("Z"); continue; }
    commands.push(`${move ? "M" : "L"}${round(point[0])} ${round(point[1])}`);
    move = false;
  }
  return commands.join(" ");
}

type IconProps = { name: IconName } & Omit<SVGProps<SVGSVGElement>, "children">;

export function Icon({ name, className, ...props }: IconProps) {
  return <svg className={className ? `icon ${className}` : "icon"} width={ICON_SIZE} height={ICON_SIZE} viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`}
    fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
    <path d={iconPathData(name)} />
  </svg>;
}
