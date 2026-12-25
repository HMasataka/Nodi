import assert from "node:assert/strict";
import { test } from "vitest";

import { createDocument } from "../src/document/commands/index.ts";
import { creationPlacement, imageCreationInput } from "../src/pages/editor/creation.ts";
import { document, frame, rectangle } from "./support/factories.ts";

const source = "data:image/png;base64,aGVsbG8=";

test("取り込む画像と SVG の初期位置は、フレームを選んでいればその中、そうでなければ最上位に決まる", () => {
  const empty = createDocument();
  assert.deepEqual(creationPlacement(empty, undefined), { x: 80, y: 80 });
  assert.deepEqual(imageCreationInput(empty, undefined, "風景.png", source), {
    type: "image", source, name: "風景", x: 80, y: 80, width: 240, height: 160,
  });

  const parent = frame({ id: "parent", children: [rectangle()] });
  assert.deepEqual(creationPlacement(document(parent), parent), { parentId: "parent", x: 24, y: 50 });
  assert.deepEqual(creationPlacement(document(parent), parent.children[0]), { x: 108, y: 108 });
  assert.deepEqual(imageCreationInput(document(parent), parent, "風景.png", source), {
    type: "image", source, name: "風景", parentId: "parent", x: 24, y: 50, width: 240, height: 160,
  });
});

test("最上位に置く位置は要素の数だけずれ、8 件で起点へ戻る", () => {
  const filled = (count: number) => document(...Array.from({ length: count }, (_, index) => rectangle({ id: `r${index}` })));
  assert.deepEqual([0, 6, 7, 8].map((count) => creationPlacement(filled(count), undefined).x), [80, 248, 276, 80]);
  assert.equal(imageCreationInput(filled(6), undefined, "photo.png", source).x, 248);
});
