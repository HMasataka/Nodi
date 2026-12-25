import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";

import type { DocumentFileAccess } from "@/persistence/documentFile.ts";

const nodiFilter = { name: "Nodi ドキュメント", extensions: ["nodi"] };

export const documentFiles: DocumentFileAccess = {
  pickOpen: () => open({ multiple: false, directory: false, filters: [nodiFilter] }),
  pickSave: (defaultPath) => save({ defaultPath, filters: [nodiFilter] }),
  read: (path) => invoke<string>("read_document", { path }),
  readAt: (path) => invoke<string>("read_document_at", { path }),
  write: (path, contents) => invoke<void>("write_document", { path, contents }),
  create: (path, contents) => invoke<void>("create_document", { path, contents }),
};
