import assert from "node:assert/strict";
import { test } from "vitest";

import { parseSvgPathData } from "../src/document/svgPathData.ts";
import { success } from "./support/factories.ts";
import type { VectorPathCommand } from "../src/document/types.ts";

const unitBox = { x: 0, y: 0, width: 1, height: 1 };

test("相対命令の制御点はすべて命令開始点から解決し、Sは直前の3次制御点を反転する", () => {
  assert.deepEqual(success(parseSvgPathData("M10 20 c1 2 3 4 5 6 s2 3 4 5", unitBox)), [
    { kind: "move", x: 10, y: 20 },
    { kind: "cubic", x1: 11, y1: 22, x2: 13, y2: 24, x: 15, y: 26 },
    { kind: "cubic", x1: 17, y1: 28, x2: 17, y2: 29, x: 19, y: 31 },
  ]);
  assert.deepEqual(success(parseSvgPathData("M0 0 Q3 6 6 0 T12 0", unitBox)), [
    { kind: "move", x: 0, y: 0 },
    { kind: "cubic", x1: 2, y1: 4, x2: 4, y2: 4, x: 6, y: 0 },
    { kind: "cubic", x1: 8, y1: -4, x2: 10, y2: -4, x: 12, y: 0 },
  ]);
});

test("線・move・closeや異なる種類の曲線を越えて制御点を引き継がない", () => {
  const afterLine = success(parseSvgPathData("M0 0 C1 1 2 2 3 3 L4 4 S5 5 6 6", unitBox));
  assert.deepEqual(afterLine[3], { kind: "cubic", x1: 4, y1: 4, x2: 5, y2: 5, x: 6, y: 6 });
  const afterMove = success(parseSvgPathData("M0 0 Q3 6 6 0 M10 10 T16 10", unitBox));
  assert.deepEqual(afterMove[3], { kind: "cubic", x1: 10, y1: 10, x2: 12, y2: 10, x: 16, y: 10 });
  const afterClose = success(parseSvgPathData("M0 0 C1 1 2 2 3 3 L4 0 Z M10 10 S12 12 14 14", unitBox));
  assert.deepEqual(afterClose[5], { kind: "cubic", x1: 10, y1: 10, x2: 12, y2: 12, x: 14, y: 14 });
  const quadraticToCubic = success(parseSvgPathData("M0 0 Q3 6 6 0 S9 9 12 0", unitBox));
  assert.deepEqual(quadraticToCubic[2], { kind: "cubic", x1: 6, y1: 0, x2: 9, y2: 9, x: 12, y: 0 });
  const cubicToQuadratic = success(parseSvgPathData("M0 0 C1 1 2 2 3 3 T9 3", unitBox));
  assert.deepEqual(cubicToQuadratic[2], { kind: "cubic", x1: 3, y1: 3, x2: 5, y2: 3, x: 9, y: 3 });
});

test("省略記法・指数・区切りなしの符号を解釈し、閉路後の相対moveは始点を基準にする", () => {
  assert.deepEqual(success(parseSvgPathData("m10 20 10 0 0 10z m5 5h2v3", { x: 10, y: 20, width: 10, height: 10 })), [
    { kind: "move", x: 0, y: 0 }, { kind: "line", x: 1, y: 0 }, { kind: "line", x: 1, y: 1 }, { kind: "close" },
    { kind: "move", x: 0.5, y: 0.5 }, { kind: "line", x: 0.7, y: 0.5 }, { kind: "line", x: 0.7, y: 0.8 },
  ]);
  assert.deepEqual(success(parseSvgPathData("M1e1-2e1 L.5-.5", unitBox)), [
    { kind: "move", x: 10, y: -20 }, { kind: "line", x: 0.5, y: -0.5 },
  ]);
});

test("失敗時のエラー区分と命令上限を維持し、解析状態を次の呼び出しへ持ち越さない", () => {
  const invalid = [
    ["M0 0 B1 1", "未対応のSVGパス命令です: B"],
    ["M0 0 A1 1 0 0 0 1", "SVGパスの円弧の引数が不足しています"],
    ["M0 0 A1 1 0 2 0 1 1", "SVGパスの円弧のフラグは0か1で指定してください"],
    ["M0 0 L", "SVGパスのL命令に座標がありません"],
    ["M0 0 L1", "SVGパスの座標が不足しています"],
    ["M0 0 C1 2", "SVGパスの曲線座標が不足しています"],
    ["M0 0 L1e999 0", "SVGパスの座標は有限値で指定してください"],
  ];
  for (const [source, message] of invalid) {
    const result = parseSvgPathData(source, unitBox);
    assert.equal(result.type, "Failure");
    if (result.type !== "Failure") assert.fail("失敗を期待しました");
    assert.equal(result.error.message, message);
    assert.deepEqual(success(parseSvgPathData("M0 0 L1 1", unitBox)), [{ kind: "move", x: 0, y: 0 }, { kind: "line", x: 1, y: 1 }]);
  }
  assert.equal(success(parseSvgPathData(`M0 0 ${"L1 1 ".repeat(2047)}`, unitBox)).length, 2048);
  assert.equal(parseSvgPathData(`M0 0 ${"L1 1 ".repeat(2048)}`, unitBox).type, "Failure");
});

type Point = { x: number; y: number };

/** 命令列の曲線と直線を細かく分けた点の列。円弧の近似の誤差を形で確かめるのに使う。 */
function sampledPoints(commands: VectorPathCommand[], steps = 16): Point[] {
  const points: Point[] = [];
  let current: Point = { x: 0, y: 0 };
  for (const command of commands) {
    if (command.kind === "close") continue;
    if (command.kind === "cubic") {
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const s = 1 - t;
        points.push({
          x: s * s * s * current.x + 3 * s * s * t * command.x1 + 3 * s * t * t * command.x2 + t * t * t * command.x,
          y: s * s * s * current.y + 3 * s * s * t * command.y1 + 3 * s * t * t * command.y2 + t * t * t * command.y,
        });
      }
    } else {
      points.push({ x: command.x, y: command.y });
    }
    current = { x: command.x, y: command.y };
  }
  return points;
}

function assertOnCircle(points: Point[], center: Point, radius: number) {
  for (const point of points) {
    const error = Math.abs(Math.hypot(point.x - center.x, point.y - center.y) - radius);
    assert.ok(error < radius * 0.0003, `(${point.x}, ${point.y}) が半径 ${radius} の円から ${error} 離れています`);
  }
}

function assertNear(actual: Point, expected: Point) {
  assert.ok(Math.abs(actual.x - expected.x) < 1e-9 && Math.abs(actual.y - expected.y) < 1e-9, `(${actual.x}, ${actual.y}) は (${expected.x}, ${expected.y}) ではありません`);
}

test("円弧を90°以下ごとの3次ベジェにし、近似した形が円に沿う", () => {
  const circle = success(parseSvgPathData("M0 10 A10 10 0 1 1 20 10 A10 10 0 1 1 0 10 Z", unitBox));
  assert.deepEqual(circle.map((command) => command.kind), ["move", "cubic", "cubic", "cubic", "cubic", "close"]);
  assertOnCircle(sampledPoints(circle), { x: 10, y: 10 }, 10);
  assert.equal(circle[2].kind === "cubic" && circle[2].x, 20);

  const quarter = success(parseSvgPathData("M100 0 A100 100 0 0 1 0 100", unitBox));
  assert.equal(quarter.length, 2);
  assertOnCircle(sampledPoints(quarter), { x: 0, y: 0 }, 100);
  // 単位円の90°の弧の制御点の長さは 4/3·tan(22.5°) ≈ 0.5523。
  const handle = 4 / 3 * Math.tan(Math.PI / 8) * 100;
  const cubic = quarter[1];
  assert.ok(cubic.kind === "cubic");
  assertNear({ x: cubic.x1, y: cubic.y1 }, { x: 100, y: handle });
  assertNear({ x: cubic.x2, y: cubic.y2 }, { x: handle, y: 100 });
});

test("大円弧と掃引の向きのフラグで、4通りの円弧を描き分ける", () => {
  // 半径10で (0,0) から (10,10) を結ぶ円は、中心 (10,0) と (0,10) の2つ。
  const cases = [
    { flags: "0 0", center: { x: 10, y: 0 }, segments: 1 },
    { flags: "0 1", center: { x: 0, y: 10 }, segments: 1 },
    { flags: "1 0", center: { x: 0, y: 10 }, segments: 3 },
    { flags: "1 1", center: { x: 10, y: 0 }, segments: 3 },
  ];
  for (const { flags, center, segments } of cases) {
    const commands = success(parseSvgPathData(`M0 0 A10 10 0 ${flags} 10 10`, unitBox));
    assert.equal(commands.length - 1, segments, flags);
    assertOnCircle(sampledPoints(commands), center, 10);
  }
});

test("円弧の角丸の矩形と、回転した楕円の円弧を描く", () => {
  const rounded = success(parseSvgPathData("M4 0 H16 A4 4 0 0 1 20 4 V16 A4 4 0 0 1 16 20 H4 A4 4 0 0 1 0 16 V4 A4 4 0 0 1 4 0 Z", unitBox));
  assert.deepEqual(rounded.map((command) => command.kind), ["move", "line", "cubic", "line", "cubic", "line", "cubic", "line", "cubic", "close"]);
  assertOnCircle(sampledPoints([{ kind: "move", x: 16, y: 0 }, rounded[2]]), { x: 16, y: 4 }, 4);
  assertOnCircle(sampledPoints([{ kind: "move", x: 4, y: 20 }, rounded[6]]), { x: 4, y: 16 }, 4);

  // x軸を90°回した横長の楕円は、縦長の楕円 (x/5)² + (y/10)² = 1 になる。
  const rotated = success(parseSvgPathData("M0 -10 A10 5 90 0 1 0 10", unitBox));
  for (const point of sampledPoints(rotated)) {
    const value = (point.x / 5) ** 2 + (point.y / 10) ** 2;
    assert.ok(Math.abs(value - 1) < 0.002, `(${point.x}, ${point.y}) が楕円から外れています`);
  }
  assert.ok(sampledPoints(rotated).every((point) => point.x >= -1e-9), "掃引1は画面上で時計回りに右側を通る");
});

test("半径が足りない円弧は終点に届くまで拡大し、半径の符号は無視する", () => {
  // 端点の距離20に対して半径1は小さいので、半径10の半円になる。
  const scaled = success(parseSvgPathData("M0 0 A1 1 0 0 1 20 0", unitBox));
  assert.equal(scaled.length - 1, 2);
  assertOnCircle(sampledPoints(scaled), { x: 10, y: 0 }, 10);
  assert.ok(sampledPoints(scaled).every((point) => point.y <= 1e-9), "掃引1の半円は上側を通る");
  assert.deepEqual(success(parseSvgPathData("M0 0 A-1 -1 0 0 1 20 0", unitBox)), scaled);
});

test("始点と同じ終点の円弧は省き、半径0の円弧は直線にする", () => {
  assert.deepEqual(success(parseSvgPathData("M0 0 L5 5 A3 3 0 0 1 5 5", unitBox)), [
    { kind: "move", x: 0, y: 0 }, { kind: "line", x: 5, y: 5 },
  ]);
  assert.deepEqual(success(parseSvgPathData("M0 0 A0 4 0 0 1 5 5", unitBox)), [
    { kind: "move", x: 0, y: 0 }, { kind: "line", x: 5, y: 5 },
  ]);
});

test("相対の円弧、区切りなしのフラグ、引数の繰り返しを読み、viewBoxへ正規化する", () => {
  const relative = success(parseSvgPathData("M10 10 a5 5 0 0 1 10 0", unitBox));
  const absolute = success(parseSvgPathData("M10 10 A5 5 0 0 1 20 10", unitBox));
  assert.deepEqual(relative, absolute);
  assert.deepEqual(success(parseSvgPathData("M10 10a5 5 0 0110 0", unitBox)), absolute);

  const repeated = success(parseSvgPathData("M0 0 a5 5 0 0 1 10 0 5 5 0 0 1 10 0", unitBox));
  assert.equal(repeated.length - 1, 4);
  const last = repeated.at(-1);
  assert.ok(last?.kind === "cubic");
  assertNear({ x: last.x, y: last.y }, { x: 20, y: 0 });

  const boxed = success(parseSvgPathData("M0 10 A10 10 0 0 1 20 10", { x: 0, y: 0, width: 20, height: 20 }));
  assert.deepEqual(boxed[0], { kind: "move", x: 0, y: 0.5 });
  assertOnCircle(sampledPoints(boxed).map((point) => ({ x: point.x * 20, y: point.y * 20 })), { x: 10, y: 10 }, 10);
});

test("円弧のあとのSとTは直前の制御点を引き継がない", () => {
  const commands = success(parseSvgPathData("M0 0 A5 5 0 0 1 10 0 S15 5 20 0", unitBox));
  assert.deepEqual(commands.at(-1), { kind: "cubic", x1: 10, y1: 0, x2: 15, y2: 5, x: 20, y: 0 });
});

test("円弧を分けた後の命令数も上限で止める", () => {
  // 半円1つは2命令。1023個で 1 + 2046 = 2047、1024個で上限を超える。
  assert.equal(success(parseSvgPathData(`M0 0 ${"a5 5 0 0 1 10 0 ".repeat(1023)}`, unitBox)).length, 2047);
  assert.equal(parseSvgPathData(`M0 0 ${"a5 5 0 0 1 10 0 ".repeat(1025)}`, unitBox).type, "Failure");
});
