import assert from "node:assert/strict";
import { Result } from "@praha/byethrow";
import { test } from "vitest";

import { createAgentApi } from "../src/agent/api.ts";
import { imageDataUri } from "../scripts/image-file.ts";
import { commit, createHistory } from "../src/document/history.ts";
import { createDocumentSession, dispatchImageRequest } from "../src/agent/sessionBridge.ts";
import { document, failure, frame, success } from "./support/factories.ts";

const source = "data:image/png;base64,iVBORw0KGgo=";

function connect(decode = async () => Result.succeed({ width: 400, height: 200 }) as Result.Result<{ width: number; height: number }, Error>) {
  const session = createDocumentSession();
  let history = createHistory(document(frame({ id: "card" })), true);
  const api = createAgentApi({ getDocument: () => history.present, getHistory: () => history, getSelectedId: () => null,
    apply(next) { history = commit(history, next); } });
  return {
    session, history: () => history,
    add: (args: Record<string, unknown>) => dispatchImageRequest(() => api, () => session.info(),
      { method: "add_image", args: { source, x: 10, y: 20, ...args }, documentSessionId: session.info().documentSessionId }, decode),
  };
}

test("大きさを省くと元の大きさ、片方だけなら縦横比を保った大きさで置く", async () => {
  for (const [args, width, height] of [
    [{}, 400, 200], [{ width: 100 }, 100, 50], [{ height: 100 }, 200, 100], [{ width: 30, height: 30 }, 30, 30],
  ] as const) {
    const target = connect();
    const result = await target.add({ ...args, name: "写真", parentId: "card" });
    assert.equal(result.ok, true);
    const card = target.history().present.children[0];
    const added = card.type === "frame" ? card.children.at(-1) : undefined;
    assert.deepEqual([added?.type, added?.name, added?.x, added?.y, added?.width, added?.height], ["image", "写真", 10, 20, width, height]);
    assert.ok(!JSON.stringify(result).includes(source));
  }
});

test("表示できない画像・ない親・不正な値では、文書を変えずに理由を返す", async () => {
  const broken = connect(async () => Result.fail(new Error("画像を表示できません")));
  const unsized = connect(async () => Result.succeed({ width: 0, height: 0 }));
  const normal = connect();
  const cases = [
    [broken, {}, /表示できません/], [unsized, { width: 10 }, /width と height/],
    [normal, { parentId: "missing" }, /親フレーム/], [normal, { width: 0 }, /./], [normal, { path: "/a.png" }, /./],
  ] as const;
  for (const [target, args, message] of cases) {
    const before = target.history();
    const result = await target.add(args);
    assert.equal(result.ok, false);
    assert.match(result.ok ? "" : result.error, message);
    assert.equal(target.history(), before);
  }
  assert.equal((await unsized.add({ width: 10, height: 10 })).ok, true);
});

test("画像の確認を待つ間に文書が切り替わったら追加しない", async () => {
  const target = connect(async () => { target.session.replace("/designs/other.nodi"); return Result.succeed({ width: 1, height: 1 }); });
  const before = target.history();
  const result = await target.add({});
  assert.equal(!result.ok && "code" in result && result.code, "document_changed");
  assert.equal(target.history(), before);
});

test("画像の形式を中身から見分け、対応しない形式と大きすぎるファイルを拒否する", () => {
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (const [bytes, type] of [
    [Buffer.from(png), "png"], [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), "jpeg"], [Buffer.from("RIFF0000WEBPVP8 "), "webp"],
    [Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), "svg+xml"],
    [Buffer.from('﻿<?xml version="1.0"?>\n<!-- 図 -->\n<!DOCTYPE svg>\n<svg viewBox="0 0 1 1"></svg>'), "svg+xml"],
  ] as const) assert.equal(success(imageDataUri(bytes)), `data:image/${type};base64,${bytes.toString("base64")}`);
  for (const text of ["GIF89a", "<html><svg></svg></html>", "text"]) assert.match(failure(imageDataUri(Buffer.from(text))).message, /PNG、JPEG、WEBP、SVG/);
  assert.equal(failure(imageDataUri(Buffer.alloc(0))).message, "画像のファイルが空です");
  assert.match(failure(imageDataUri(Buffer.concat([Buffer.from(png), Buffer.alloc(5_000_000)]))).message, /5 MB/);
});
