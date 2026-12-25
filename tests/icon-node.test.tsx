import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { test } from "vitest";

import { CanvasNodes } from "../src/pages/editor/components/molecules/CanvasNode/CanvasNode.tsx";
import { createAgentApi } from "../src/agent/api.ts";
import { createHistory } from "../src/document/history.ts";
import { dispatchAgentRequest } from "../src/agent/bridge.ts";
import { renderSingleFramePng } from "./support/framePng.ts";
import { resolveDocumentInstances } from "../src/document/instances.ts";
import { addNode, setIcon, setInstanceOverride } from "../src/document/commands/index.ts";
import { component, document, frame, icon, instance, success, text } from "./support/factories.ts";
import type { Document, IconNode } from "../src/document/types.ts";
import { iconLibraryVersion, iconNames, iconShape, searchIcons } from "../src/document/iconLibrary.ts";
import { overrideValueIssues, parseDocument, serializeDocument } from "../src/persistence/format.ts";

const interaction = { onNodePointerDown() {}, onResizePointerDown() {}, onNodePointerMove() {}, onNodePointerUp() {}, onImageError() {} };

// ボタンの中に置いた矢印のアイコン。インスタンスでアイコン名と色を変える。
const button = component({ id: "cp_button", name: "ボタン", node: frame({ id: "button-root", children: [
  text({ id: "button-label", content: "次へ" }),
  icon({ id: "button-icon", name: "矢印", icon: "arrow-right" }),
] }) });

function design(): Document {
  return { ...document(instance({ id: "use", componentRef: "cp_button" }), icon({ id: "home", name: "ホーム", x: 10, y: 20, width: 48, height: 48 })), components: [button] };
}

test("アイコン集のデータはインストールした lucide の版から作り、名前で探せる", () => {
  const installed = JSON.parse(readFileSync(new URL("../node_modules/lucide/package.json", import.meta.url), "utf8")).version;
  assert.equal(iconLibraryVersion("lucide"), installed, "lucide を更新したら node scripts/build-lucide-icons.ts で作り直す");
  assert.ok(iconNames("lucide").length > 1000);
  assert.deepEqual(searchIcons("lucide", "house").slice(0, 1), ["house"]);
  assert.ok(searchIcons("lucide", "arrow right").every((name) => name.includes("arrow") && name.includes("right")));
  assert.deepEqual(searchIcons("lucide", "constructor"), []);
});

test("縦横比を保って中央に収め、線の太さも同じ割合で太くする。塗る部分も持つ", () => {
  const wide = iconShape(icon({ width: 96, height: 48, style: { strokeWidth: 1.5 } }));
  assert.ok(wide);
  assert.equal(wide.strokeWidth, 3);
  const xs = wide.stroke.flatMap((command) => "x" in command ? [command.x] : []);
  assert.ok(Math.min(...xs) >= 24 && Math.max(...xs) <= 72, "幅の余りは左右に均等に分ける");
  assert.equal(iconShape(icon({ icon: "house" }))?.fill.length, 0);
  assert.ok((iconShape(icon({ icon: "brain-circuit" }))?.fill.length ?? 0) > 0);
  assert.equal(iconShape(icon({ icon: "no-such-icon" })), undefined);
});

test("アイコンを保存し、既定の色と線の太さは省く。存在しない名前・形式の違う名前・アイコンでない要素への上書きは読み込みで拒否する", () => {
  const original = design();
  const json = JSON.parse(success(serializeDocument(original)));
  assert.deepEqual(json.children[1], { id: "home", name: "ホーム", x: 10, y: 20, width: 48, height: 48, type: "icon", library: "lucide", icon: "house" });
  assert.deepEqual(success(parseDocument(JSON.stringify(json))), original);
  const styled = { ...json, children: [json.children[0], { ...json.children[1], style: { color: "#ff0000", strokeWidth: 1 } }] };
  assert.deepEqual((success(parseDocument(JSON.stringify(styled))).children[1] as IconNode).style, { color: "#ff0000", strokeWidth: 1 });
  const broken = [
    { ...json, children: [json.children[0], { ...json.children[1], icon: "no-such-icon" }] },
    { ...json, children: [json.children[0], { ...json.children[1], icon: "House" }] },
    { ...json, children: [json.children[0], { ...json.children[1], library: "material" }] },
    { ...json, children: [json.children[0], { ...json.children[1], style: { strokeWidth: 0 } }] },
    { ...json, children: [{ ...json.children[0], overrides: { "button-icon": { icon: "no-such-icon" } } }] },
    { ...json, children: [{ ...json.children[0], overrides: { "button-label": { icon: "house" } } }] },
  ];
  for (const value of broken) assert.equal(parseDocument(JSON.stringify(value)).type, "Failure", JSON.stringify(value.children));
});

test("インスタンスでアイコン名と色を上書きする。種類に合わない属性と存在しない名前はエラーにする", () => {
  const overridden = success(setInstanceOverride(design(), "use", "button-icon", { icon: "arrow-left", style: { color: "#ff0000" } }, overrideValueIssues));
  const [root] = resolveDocumentInstances(overridden).children;
  const resolved = root.type === "frame" ? root.children[1] : undefined;
  assert.deepEqual(resolved?.type === "icon" ? [resolved.icon, resolved.style.color] : [], ["arrow-left", "#ff0000"]);
  assert.match((setInstanceOverride(design(), "use", "button-icon", { icon: "no-such-icon" }, overrideValueIssues) as { error: Error }).error.message, /no-such-icon/);
  assert.equal(setInstanceOverride(design(), "use", "button-label", { icon: "house" }, overrideValueIssues).type, "Failure");
  assert.equal(setInstanceOverride(design(), "use", "button-icon", { content: "x" }, overrideValueIssues).type, "Failure");
});

test("編集画面と PNG で、同じ形を線の端と角を丸めて描き、パレット色はテーマで解決する", async () => {
  const node = icon({ id: "star", name: "星", icon: "star", width: 48, height: 48, style: { color: "#ff0000" } });
  const markup = renderToStaticMarkup(<CanvasNodes nodes={[node]} selectedId={null} interaction={interaction} />);
  const shape = iconShape(node)!;
  assert.match(markup, /aria-label="星"/);
  assert.match(markup, /stroke="#ff0000" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/);

  const strokes: { strokeStyle: unknown; lineWidth: unknown; lineCap: unknown; lineJoin: unknown; points: number }[] = [];
  let points = 0;
  const ctx = new Proxy({ measureText: () => ({ width: 0 }), letterSpacing: "0px" } as Record<string | symbol, unknown>, {
    get: (target, key) => key in target ? target[key]
      : key === "beginPath" ? () => { points = 0; }
        : key === "stroke" ? () => { strokes.push({ strokeStyle: target.strokeStyle, lineWidth: target.lineWidth, lineCap: target.lineCap, lineJoin: target.lineJoin, points }); }
          : key === "moveTo" || key === "lineTo" || key === "bezierCurveTo" ? () => { points += 1; }
            : () => ({ addColorStop() {} }),
    set: (target, key, value) => { target[key] = value; return true; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ctx, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  const environment = { createCanvas: () => canvas as unknown as HTMLCanvasElement, loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement };
  const inked = { ...node, style: { ...node.style, color: { type: "palette" as const, id: "pc_ink" } } };
  const palette = [{ id: "pc_ink", name: "文字", color: "#111111", themes: { dark: "#eeeeee" } }];
  success(await renderSingleFramePng(frame({ id: "screen", theme: "dark", style: { fill: null }, children: [inked] }), environment, { palette }));
  assert.deepEqual(strokes, [{ strokeStyle: "#eeeeee", lineWidth: 4, lineCap: "round", lineJoin: "round", points: shape.stroke.filter((command) => command.kind !== "close").length }]);
});

test("アイコンを作り、名前・色・線の太さを変える。存在しない名前はエラーにする", () => {
  const created = success(addNode(document(), { type: "icon", icon: "bell", x: 0, y: 0, width: 24, height: 24 }));
  assert.equal(created.node.name, "アイコン 1");
  assert.deepEqual(created.node.type === "icon" ? [created.node.library, created.node.icon, created.node.style] : [], ["lucide", "bell", { color: "#272b29", strokeWidth: 2 }]);
  assert.match((addNode(document(), { type: "icon", icon: "no-such-icon", x: 0, y: 0, width: 24, height: 24 }) as { error: Error }).error.message, /lucide\/no-such-icon/);
  assert.equal(addNode(document(), { type: "icon", icon: "bell", x: 0, y: 0, width: 24, height: 24, strokeWidth: -1 }).type, "Failure");

  const updated = success(setIcon(design(), "home", { icon: "bell", color: "#00ff00", strokeWidth: 1 }));
  assert.deepEqual(updated.children[1].type === "icon" ? [updated.children[1].icon, updated.children[1].style] : [], ["bell", { color: "#00ff00", strokeWidth: 1 }]);
  const same = design();
  assert.equal(success(setIcon(same, "home", { icon: "house" })), same);
  assert.equal(setIcon(design(), "home", { icon: "no-such-icon" }).type, "Failure");
  assert.equal(setIcon(design(), "use", { icon: "bell" }).type, "Failure");
  assert.equal(setIcon(design(), "home", {}).type, "Failure");
});

test("MCP でアイコンを探し、置き、名前を変え、インスタンスで上書きする", () => {
  let current = design();
  const api = createAgentApi({ getDocument: () => current, getHistory: () => createHistory(current), getSelectedId: () => null, apply: (next) => { current = next; } });
  const found = dispatchAgentRequest(api, "search_icons", { query: "calendar check", limit: 3 });
  assert.equal(found.ok, true);
  assert.equal(found.data.library, "lucide");
  assert.ok(found.data.icons.length <= 3 && found.data.icons.includes("calendar-check"));

  const added = dispatchAgentRequest(api, "add_element", { type: "icon", icon: "settings", x: 0, y: 0, width: 32, height: 32, color: "#123456" });
  assert.equal(added.ok, true);
  assert.deepEqual([added.data.library, added.data.icon, added.data.style], ["lucide", "settings", { color: "#123456", strokeWidth: 2 }]);
  assert.equal(dispatchAgentRequest(api, "add_element", { type: "icon", icon: "no-such-icon", x: 0, y: 0, width: 32, height: 32 }).ok, false);
  assert.equal(dispatchAgentRequest(api, "set_icon", { id: added.data.id, icon: "cog" }).data?.icon, "cog");
  assert.equal(dispatchAgentRequest(api, "set_icon", { id: added.data.id, icon: "no-such-icon" }).ok, false);
  assert.equal(dispatchAgentRequest(api, "set_instance_override", { id: "use", childId: "button-icon", override: { icon: "arrow-down", style: { color: "#ff0000" } } }).ok, true);
  const use = current.children[0];
  assert.deepEqual(use.type === "instance" ? use.overrides["button-icon"] : undefined, { icon: "arrow-down", style: { color: "#ff0000" } });
});
