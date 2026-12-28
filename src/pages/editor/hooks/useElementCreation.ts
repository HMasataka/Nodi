import type { EditorSession } from "@/pages/editor/hooks/useEditorDocument";
import { readImageFile } from "@/ipc/imageFiles";
import { creationPlacement, iconCreationInput, imageCreationInput } from "@/pages/editor/creation";
import { importSvgPaths, svgSizeIssue } from "@/document/svgPath.ts";

export function useElementCreation(session: EditorSession) {
  const { state: { selected }, editor, agentApi } = session;
  const { setError, reportFailure, setSelectedId } = editor;

  function add(input: Parameters<typeof agentApi.add>[0]) {
    const result = agentApi.add(input);
    if (reportFailure(result)) return;
    setSelectedId(result.value.id);
  }

  function createIcon(icon: string, center: { x: number; y: number }) {
    add(iconCreationInput(selected, icon, center));
  }

  async function importImage(file: File) {
    const imported = await readImageFile(file);
    if (reportFailure(imported)) return;
    add(imageCreationInput(editor.design(), selected, file.name, imported.value));
  }

  async function importSvg(file: File) {
    if (!file.name.toLowerCase().endsWith(".svg")) { setError("SVGファイルを選んでください"); return; }
    const sizeIssue = svgSizeIssue(file.size);
    if (sizeIssue) { setError(sizeIssue); return; }
    let source: string;
    try { source = await file.text(); }
    catch { setError("SVGファイルを読み取れません"); return; }
    const parsed = importSvgPaths(source);
    if (reportFailure(parsed)) return;
    const result = agentApi.importSvg({ icon: parsed.value, name: file.name.replace(/\.svg$/i, "") || "アイコン",
      ...creationPlacement(editor.design(), selected) });
    if (reportFailure(result)) return;
    setSelectedId(result.value.id);
  }

  return { createIcon, importImage, importSvg };
}
