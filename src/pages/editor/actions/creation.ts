import type { AgentApi } from "@/agent/api";
import type { DocumentNode } from "@/document/types.ts";
import type { DocumentStore } from "@/pages/editor/documentStore.ts";
import type { EditorSelection } from "@/pages/editor/hooks/useEditorDocument";
import { findNode } from "@/document/commands/index.ts";
import { onPage } from "@/document/pages.ts";
import { readImageFile } from "@/ipc/imageFiles";
import { creationPlacement, iconCreationInput, imageCreationInput } from "@/pages/editor/creation";
import { importSvgPaths, svgSizeIssue } from "@/document/svgPath.ts";

/** 要素の作成・画像の読み込み・SVG の取り込み。作った要素は、選択中の要素に合わせた場所に置いて選ぶ。 */
export function creationActions({ get, design, pageId, setError, reportFailure, setSelectedId }: DocumentStore, agentApi: AgentApi, { selected }: Pick<EditorSelection, "selected">) {
  function add(input: Parameters<AgentApi["add"]>[0]) {
    const result = agentApi.add(input);
    if (reportFailure(result)) return;
    setSelectedId(result.value.id);
  }

  /** 読み込みを始めたときに選んでいた要素の、今の状態。待つ間に文書が切り替わっていたら、理由を出して null を返す。 */
  function startLoading(kind: string): () => { selected: DocumentNode | undefined } | null {
    const { documentSessionId } = get();
    return () => {
      if (get().documentSessionId === documentSessionId) return { selected: selected && findNode(design(), selected.id) };
      setError(`${kind}の読み込み中に文書が切り替わったため、取り込みを中止しました`);
      return null;
    };
  }

  function createIcon(icon: string, center: { x: number; y: number }) {
    add(iconCreationInput(selected, icon, center));
  }

  async function importImage(file: File) {
    const finishLoading = startLoading("画像");
    const imported = await readImageFile(file);
    const target = finishLoading();
    if (!target || reportFailure(imported)) return;
    add(imageCreationInput(onPage(design(), pageId()), target.selected, file.name, imported.value));
  }

  async function importSvg(file: File) {
    if (!file.name.toLowerCase().endsWith(".svg")) { setError("SVGファイルを選んでください"); return; }
    const sizeIssue = svgSizeIssue(file.size);
    if (sizeIssue) { setError(sizeIssue); return; }
    const finishLoading = startLoading("SVG");
    const source = await file.text().catch(() => null);
    const target = finishLoading();
    if (!target) return;
    if (source === null) { setError("SVGファイルを読み取れません"); return; }
    const parsed = importSvgPaths(source);
    if (reportFailure(parsed)) return;
    const result = agentApi.importSvg({ icon: parsed.value, name: file.name.replace(/\.svg$/i, "") || "アイコン",
      ...creationPlacement(onPage(design(), pageId()), target.selected) });
    if (reportFailure(result)) return;
    setSelectedId(result.value.id);
  }

  return { createIcon, importImage, importSvg };
}
