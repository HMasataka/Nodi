import { readImageFile } from "@/ipc/imageFiles";
import type { useEditorDocument } from "@/pages/editor/hooks/useEditorDocument";
import { creationPlacement, iconCreationInput, imageCreationInput } from "@/pages/editor/creation";
import { importSvgPaths, svgSizeIssue } from "@/document/svgPath.ts";

export function useElementCreation(session: ReturnType<typeof useEditorDocument>) {
  const { agentApi, designRef, selected, setError, reportFailure, setSelectedId } = session;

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
    add(imageCreationInput(designRef.current, selected, file.name, imported.value));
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
      ...creationPlacement(designRef.current, selected) });
    if (reportFailure(result)) return;
    setSelectedId(result.value.id);
  }

  return { createIcon, importImage, importSvg };
}
