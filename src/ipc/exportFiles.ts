import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";

import { EXPORT_FORMATS, type ExportFileAccess } from "@/export/saveExport.ts";

export const exportFiles: ExportFileAccess = {
  pickSave: (defaultPath, format) => save({ defaultPath, filters: [{ name: `${EXPORT_FORMATS[format].label} 画像`, extensions: [format] }] }),
  write: (path, bytes) => invoke<void>("write_export", { path, bytes: Array.from(bytes) }),
};
