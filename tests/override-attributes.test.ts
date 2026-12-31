import assert from "node:assert/strict";
import { test } from "vitest";

import { internalNodeAttributes } from "../src/persistence/format.ts";
import { OVERRIDE_EXCLUDED_KEYS } from "../src/document/overridePath.ts";

const GEOMETRY = ["name", "variableRefs", "x", "y", "width", "height", "rotation", "skewX", "skewY", "flipX", "flipY", "annotation", "visible", "layoutPositioning", "opacity", "shadows", "blur", "blendMode", "grain",
  "widthConstraint", "heightConstraint", "animations", "interactions"];

// 上書きできる属性の一覧。要素に属性を足して検査が落ちたら、上書きできるならここに、できないなら OVERRIDE_EXCLUDED_KEYS に理由とともに足す。
const OVERRIDABLE: Record<Exclude<keyof typeof OVERRIDE_EXCLUDED_KEYS, "note">, string[]> = {
  rectangle: [...GEOMETRY, "backdropBlur", "style"],
  ellipse: [...GEOMETRY, "backdropBlur", "style"],
  path: [...GEOMETRY, "backdropBlur", "commands", "fillRule", "style"],
  image: [...GEOMETRY, "style", "source"],
  icon: [...GEOMETRY, "library", "icon", "style"],
  frame: [...GEOMETRY, "backdropBlur", "style", "clipContent", "layoutMode", "padding", "gap", "paddingRef", "gapRef", "layoutWrap", "rowGap", "gridColumns", "gridRowHeight", "theme", "alignItems", "justifyContent"],
  text: [...GEOMETRY, "content", "style", "textStyle", "marks"],
  // 入れ子のインスタンスの組み合わせは、外側のインスタンスから選び直せる。
  instance: [...GEOMETRY, "variant"],
};

test("要素の属性は、すべて上書きできるか上書きできない一覧に入っているかのどちらかに決まっている", () => {
  const attributes = internalNodeAttributes();
  for (const [type, overridable] of Object.entries(OVERRIDABLE) as [keyof typeof OVERRIDABLE, string[]][]) {
    const excluded = OVERRIDE_EXCLUDED_KEYS[type];
    for (const key of excluded) assert.ok(attributes[type].includes(key), `${type} の除く一覧に要素にない属性があります: ${key}`);
    const undecided = attributes[type].filter((key) => !excluded.includes(key) && !overridable.includes(key));
    assert.deepEqual(undecided, [], `${type} の上書きの扱いが決まっていない属性があります`);
    assert.deepEqual(overridable.filter((key) => !attributes[type].includes(key)), [], `${type} の上書きできる一覧に要素にない属性があります`);
  }
});
