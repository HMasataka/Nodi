import { PATH_FILL_RULES, type VectorPathCommand } from "@/document/types.ts";

export const MIN_PATH_COMMANDS = 2;
export const MAX_PATH_COMMANDS = 2048;

/** 命令の種類ごとの座標の項目。 */
const COORDINATE_FIELDS: Record<VectorPathCommand["kind"], readonly string[]> = {
  move: ["x", "y"], line: ["x", "y"], cubic: ["x1", "y1", "x2", "y2", "x", "y"], close: [],
};

/** すべての部分が閉じているか。 */
export function isClosedPath(commands: readonly VectorPathCommand[]): boolean {
  return commands.every((command, index) => command.kind === "close" || (index < commands.length - 1 && commands[index + 1].kind !== "move"));
}

export function vectorPathIssue(commands: unknown, fillRule: unknown): string | null {
  if (!(PATH_FILL_RULES as readonly unknown[]).includes(fillRule)) return "塗り規則が不正です";
  if (!Array.isArray(commands) || commands.length < MIN_PATH_COMMANDS || commands.length > MAX_PATH_COMMANDS) return `パス命令は${MIN_PATH_COMMANDS}〜${MAX_PATH_COMMANDS}個で指定してください`;
  let segments = 0;
  let closed = false;
  for (const [index, value] of commands.entries()) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return "パス命令が不正です";
    const command = value as Record<string, unknown>;
    if (command.kind === "move") {
      if (segments === 0 && index > 0) return "空のサブパスは作成できません";
      segments = 0;
      closed = false;
    } else if (command.kind === "line" || command.kind === "cubic") {
      if (closed || index === 0) return "移動命令の後に線分を指定してください";
      segments++;
    } else if (command.kind === "close") {
      if (closed || segments < 2) return "閉じるパスには2本以上の線分が必要です";
      closed = true;
    } else return "パス命令が不正です";
    const fields = COORDINATE_FIELDS[command.kind];
    if (Object.keys(command).sort().join() !== ["kind", ...fields].sort().join() || fields.some((field) => !Number.isFinite(command[field]))) return "パス座標は有限値で指定してください";
  }
  if (commands[0].kind !== "move" || segments === 0) return "パスは移動命令と線分が必要です";
  return null;
}
