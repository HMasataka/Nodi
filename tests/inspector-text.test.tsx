import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { noOperation } from "./support/handlers.ts";
import { text } from "./support/factories.ts";
import { TextAppearance } from "../src/pages/editor/components/molecules/TextAppearance/TextAppearance.tsx";
import type { TextMarkRangeEdit } from "../src/document/types.ts";
import { fakeEvent, mount } from "./support/mount.ts";

test("書体・サイズと太さ・行高と字間・揃えを並べ、選択範囲の装飾をアイコンボタンで切り換える", () => {
  const node = text({ style: { fontFamily: "serif", fontSize: 22, fontWeight: 600, lineHeight: 1.3, letterSpacing: 0, textAlign: "center" } });
  const markup = renderToStaticMarkup(<TextAppearance node={node} onTextContent={noOperation} onTextStyle={noOperation} onTextMarkRange={noOperation} />);
  const labels = [...markup.matchAll(/class="field-label-text"[^>]*>([^<]+)</g)].map(([, label]) => label);
  assert.deepEqual(labels.slice(0, 5), ["書体", "サイズ", "太さ", "行高", "字間"]);
  assert.match(markup, /<span class="font-picker-value">セリフ<\/span>/);
  assert.match(markup, /value="600" selected=""/);
  assert.match(markup, /aria-checked="true"[^>]*>中央</);
  for (const label of ["太字", "下線", "コード", "選択範囲の文字色を戻す", "選択範囲の書体を戻す", "選択範囲のサイズを戻す"]) assert.match(markup, new RegExp(`<button disabled=""[^>]*aria-label="${label}"`));
  assert.match(markup, /本文から文字を選択してください/);
});

test("選んだ文字のサイズを入力して変え、元に戻すボタンで外す", async () => {
  const edits: TextMarkRangeEdit[] = [];
  const node = text({ content: "6,269円", style: { fontSize: 22 }, marks: [{ start: 5, end: 6, fontSize: 12 }] });
  const page = await mount(() => <TextAppearance node={node} onTextContent={noOperation} onTextStyle={noOperation} onTextMarkRange={(edit) => { edits.push(edit); }} />);
  const editor = page.get("テキスト本文");
  await page.act(() => editor.props.onSelect(fakeEvent(editor, { currentTarget: { selectionStart: 5, selectionEnd: 6 } })));
  const group = page.get("選択範囲の装飾");
  const size = () => group.descendants.find((element) => element.tagName === "input" && element.props.type === "number")!;
  assert.equal(size().props.value, "12");
  await page.act(() => size().props.onChange(fakeEvent(size(), { currentTarget: { value: "14" } })));
  await page.act(() => size().props.onBlur(fakeEvent(size())));
  await page.act(() => page.get("選択範囲のサイズを戻す").props.onClick());
  assert.deepEqual(edits.map(({ start, end, patch }) => [start, end, patch]), [[5, 6, { fontSize: 14 }], [5, 6, { fontSize: null }]]);
});
