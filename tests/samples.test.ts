import assert from "node:assert/strict";
import { test } from "vitest";
import { readdir, readFile } from "node:fs/promises";

import { success } from "./support/factories.ts";
import { parseDocument, serializeDocument } from "../src/persistence/format.ts";

test("全サンプルを現行形式で開いて保存し直せる", async () => {
  const directory = new URL("../samples/", import.meta.url);
  const names = (await readdir(directory)).filter((name) => name.endsWith(".nodi"));
  assert.ok(names.length > 0);

  for (const name of names) {
    const text = await readFile(new URL(name, directory), "utf8");
    const loaded = parseDocument(text);
    assert.equal(loaded.type, "Success", `${name} を読み込めません`);
    const saved = serializeDocument(loaded.value);
    assert.equal(saved.type, "Success", `${name} を保存できません`);
    assert.deepEqual(success(parseDocument(saved.value)), loaded.value);
  }
});
