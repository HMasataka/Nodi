import { createDocumentStore } from "../../src/pages/editor/documentStore.ts";
import { createHistory } from "../../src/document/history.ts";

/** 開いている文書の情報だけを使うテストのための、編集画面の文書。`replace` で別の文書に替え、`saved` で保存したことにする。 */
export function documentSession() {
  const editor = createDocumentStore();
  return {
    info: editor.sessionInfo,
    replace(path: string | null) { editor.replace(createHistory(editor.design()), path === null ? null : { path, contents: "" }); },
    saved(path: string) { editor.markFileSaved({ path, contents: "" }, editor.design()); },
  };
}
