import { useState } from "react";

import type { DocumentNode } from "@/document/types";
import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { pngFiles } from "@/ipc/pngFiles";
import { renderFramePng } from "@/export/framePng";
import { savePng } from "@/export/savePng";
import { createStore, useStore } from "@/pages/editor/store.ts";

/** 選択中のフレームの PNG への書き出し。`playback` の時点の見た目で書き出す。終わるまで次の書き出しは始めない。 */
export function useFrameExport(editor: DocumentStore, selected: DocumentNode | undefined, playback: { playhead: number; scrollProgress: number }) {
  const [exporting] = useState(() => createStore(false));

  async function exportFrame() {
    if (selected?.type !== "frame" || exporting.get()) return;
    exporting.set(true);
    try {
      const rendered = await renderFramePng(editor.design(), selected.id, undefined, { timeMs: playback.playhead, scrollProgress: playback.scrollProgress });
      if (editor.reportFailure(rendered)) return;
      const name = selected.name.trim().replace(/[\\/:*?"<>|]/g, "_") || "frame";
      const saved = await savePng(pngFiles, rendered.value, `${name}.png`);
      if (editor.reportFailure(saved)) return;
      if (saved.value !== null) editor.setError(null);
    } finally {
      exporting.set(false);
    }
  }

  return { isExporting: useStore(exporting), onExportFrame: () => { void exportFrame(); } };
}
