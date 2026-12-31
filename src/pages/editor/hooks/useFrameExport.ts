import { useState } from "react";
import { type ExportFormat, saveExport } from "@/export/saveExport.ts";

import type { DocumentNode } from "@/document/types";
import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import { exportFiles } from "@/ipc/exportFiles.ts";
import { renderFramePng } from "@/export/framePng";
import { renderFrameSvg } from "@/export/frameSvg.ts";
import { createStore, useStore } from "@/pages/editor/store.ts";

/** 選択中のフレームの PNG か SVG への書き出し。`playback` の時点の見た目で書き出す。終わるまで次の書き出しは始めない。 */
export function useFrameExport(editor: DocumentStore, selected: DocumentNode | undefined, playback: { playhead: number; scrollProgress: number }) {
  const [exporting] = useState(() => createStore<ExportFormat | null>(null));

  async function exportFrame(format: ExportFormat) {
    if (selected?.type !== "frame" || exporting.get()) return;
    exporting.set(format);
    try {
      const rendered = await (format === "png" ? renderFramePng : renderFrameSvg)(editor.design(), selected.id, undefined, { timeMs: playback.playhead, scrollProgress: playback.scrollProgress });
      if (editor.reportFailure(rendered)) return;
      const name = selected.name.trim().replace(/[\\/:*?"<>|]/g, "_") || "frame";
      const saved = await saveExport(format, exportFiles, rendered.value, `${name}.${format}`);
      if (editor.reportFailure(saved)) return;
      if (saved.value !== null) editor.setError(null);
    } finally {
      exporting.set(null);
    }
  }

  return { exporting: useStore(exporting), onExportFrame: (format: ExportFormat) => { void exportFrame(format); } };
}
