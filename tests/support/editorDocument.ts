import { useEditorActions } from "../../src/pages/editor/hooks/useEditorActions.ts";
import { useEditorDocument } from "../../src/pages/editor/hooks/useEditorDocument.ts";

/** 編集画面の文書と、画面からの編集操作。`renderHook` か `renderHookOnce` で動かす。 */
export function useEditor() {
  const session = useEditorDocument();
  return { session, actions: useEditorActions(session, { playhead: 0, scrollProgress: 0 }) };
}
