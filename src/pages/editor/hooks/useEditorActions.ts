import { componentActions } from "@/pages/editor/actions/components.ts";
import { creationActions } from "@/pages/editor/actions/creation.ts";
import type { EditorSession } from "@/pages/editor/hooks/useEditorDocument";
import { elementActions } from "@/pages/editor/actions/elements.ts";
import { fontActions } from "@/pages/editor/actions/fonts.ts";
import { inspectorActions } from "@/pages/editor/actions/inspector.ts";
import { pageActions } from "@/pages/editor/actions/pages.ts";
import { paletteActions } from "@/pages/editor/actions/palette.ts";
import { spacingActions } from "@/pages/editor/actions/spacing.ts";
import { textStyleActions } from "@/pages/editor/actions/textStyles.ts";
import { themeActions } from "@/pages/editor/actions/themes.ts";
import { timelineActions } from "@/pages/editor/actions/timeline.ts";
import { useFrameExport } from "@/pages/editor/hooks/useFrameExport.ts";
import { variableActions } from "@/pages/editor/actions/variables.ts";

/** 画面からの編集操作。選択中の要素への操作は、画面に出ている選択（`state`）に当てる。 */
export function useEditorActions({ state, editor, agentApi }: Pick<EditorSession, "state" | "editor" | "agentApi">, playback: { playhead: number; scrollProgress: number }) {
  const elements = elementActions(editor, state);
  const frameExport = useFrameExport(editor, state.selected, playback);
  return {
    ...creationActions(editor, agentApi, state),
    ...elements,
    spacingTokens: spacingActions(editor),
    pages: pageActions(editor),
    palette: paletteActions(editor),
    variables: variableActions(editor),
    textStyles: textStyleActions(editor),
    fonts: fontActions(editor),
    themes: themeActions(editor),
    inspector: { ...inspectorActions(editor, agentApi, state, elements), ...frameExport },
    components: componentActions(editor, state),
    timeline: timelineActions(editor, state),
  };
}
