import type { AgentApi } from "@/agent/api";
import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { EditorSelection } from "@/pages/editor/hooks/useEditorDocument";
import { readImageFile } from "@/ipc/imageFiles";
import { creationPlacement, iconCreationInput, imageCreationInput } from "@/pages/editor/creation";
import { importSvgPaths, svgSizeIssue } from "@/document/svgPath.ts";

/** 要素の作成・画像の読み込み・SVG の取り込み。作った要素は、選択中の要素に合わせた場所に置いて選ぶ。 */
export function creationActions({ design, setError, reportFailure, setSelectedId }: DocumentStore, agentApi: AgentApi, { selected }: Pick<EditorSelection, "selected">) {
  function add(input: Parameters<AgentApi["add"]>[0]) {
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
    add(imageCreationInput(design(), selected, file.name, imported.value));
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
      ...creationPlacement(design(), selected) });
    if (reportFailure(result)) return;
    setSelectedId(result.value.id);
  }

  return { createIcon, importImage, importSvg };
}
