import assert from "node:assert/strict";
import { test } from "vitest";

import { readFile } from "node:fs/promises";

import { INITIAL_PANEL_LAYOUT, togglePanel, workspaceColumns } from "../src/pages/editor/panelLayout.ts";

test("左パネル 240px・キャンバス・右パネル 280px を並べ、閉じた列はキャンバスに譲る", () => {
  assert.equal(workspaceColumns({ left: true, right: true }), "240px minmax(0, 1fr) 280px");
  assert.equal(workspaceColumns({ left: false, right: true }), "minmax(0, 1fr) 280px");
  assert.equal(workspaceColumns({ left: true, right: false }), "240px minmax(0, 1fr)");
  assert.equal(workspaceColumns({ left: false, right: false }), "minmax(0, 1fr)");
});

test("左右のパネルとタイムラインを個別に開閉し、タイムラインは閉じて始める", () => {
  assert.deepEqual(INITIAL_PANEL_LAYOUT, { left: true, right: true, timeline: false });
  const initial = INITIAL_PANEL_LAYOUT;
  assert.deepEqual(togglePanel(initial, "left"), { left: false, right: true, timeline: false });
  assert.deepEqual(togglePanel(initial, "right"), { left: true, right: false, timeline: false });
  assert.deepEqual(togglePanel(initial, "timeline"), { left: true, right: true, timeline: true });
  assert.deepEqual(togglePanel(togglePanel(initial, "left"), "left"), initial);
});

test("タイムラインは高さ 228px を占め、残りをキャンバスの舞台が使う", async () => {
  const css = await readFile(new URL("../src/App.css", import.meta.url), "utf8");
  assert.match(css, /\.timeline \{[^}]*flex: none;[^}]*height: 228px;/);
  assert.match(css, /\.canvas-stage \{[^}]*flex: 1;/);
});
