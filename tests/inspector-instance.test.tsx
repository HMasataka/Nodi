import assert from "node:assert/strict";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { Inspector } from "../src/pages/editor/components/organisms/Inspector/Inspector.tsx";
import { InstanceOverrides } from "../src/pages/editor/components/molecules/InstanceOverrides/InstanceOverrides.tsx";

import { frame, instance, text } from "./support/factories.ts";
import { inspectorHandlers, noOperation } from "./support/handlers.ts";

const definition = frame({ id: "root", children: [text({ id: "title", name: "Title", content: "Quiet objects" }), text({ id: "meta", name: "Meta", content: "2026" })] });

test("上書きの行に定義の要素を並べ、上書きしている属性の名前と矢印を置く", () => {
  const markup = renderToStaticMarkup(<InstanceOverrides node={definition} overrides={{ title: { content: "Everyday forms", style: { color: "#ff0000" } } }} onOpen={noOperation} />);
  assert.match(markup, /<button type="button" class="override-row is-overridden"><span class="override-row-name" title="Title">Title<\/span><span class="override-row-summary">文言・文字色<\/span>/);
  assert.match(markup, /<button type="button" class="override-row"><span class="override-row-name" title="Meta">Meta<\/span><span class="override-row-summary"><\/span>/);
});

test("コンポーネントの節に参照元へのリンクと切り離しを置く", () => {
  const markup = renderToStaticMarkup(<Inspector {...inspectorHandlers} selected={instance({ componentRef: "c1" })} componentName="Project card" componentNode={definition} />);
  assert.match(markup, /class="link-row" title="アセットで参照元を表示"><span>Project card<\/span>/);
  assert.match(markup, /class="button button-secondary">切り離す</);
  assert.equal(markup.match(/class="override-row[" ]/g)?.length, 2);
});
