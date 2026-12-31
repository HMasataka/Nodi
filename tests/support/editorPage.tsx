import type { ReactNode } from "react";
import { vi } from "vitest";

import EditorPage from "../../src/pages/editor/index.tsx";
import { mount } from "./mount.ts";
import type { RecoveryFileAccess } from "../../src/persistence/recovery.ts";

// 画面の各領域は、受け取った値を記録して目印だけを置く部品に置き換え、EditorPage が渡す内容と置き場所を確かめる。
const page = vi.hoisted(() => ({
  props: {} as Record<string, any>, files: new Map<string, string>(), openPath: "", notifyChange: () => {}, recovery: {} as RecoveryFileAccess,
  session: {} as Record<string, any>, sendRequest: (() => {}) as (event: { payload: object }) => void, responses: new Map<string, any>(),
}));
const region = vi.hoisted(() => (name: string) => ({
  [name]: (props: object): ReactNode => { page.props[name] = props; return <div data-region={name} />; },
}));

vi.mock("../../src/pages/editor/components/organisms/Canvas", () => region("Canvas"));
vi.mock("../../src/pages/editor/components/organisms/LayersPanel", () => region("LayersPanel"));
vi.mock("../../src/pages/editor/components/organisms/AssetsPanel", () => ({ ...region("AssetsPanel"), fontFilesOf: () => [] }));
vi.mock("../../src/pages/editor/components/organisms/Inspector", () => region("Inspector"));
vi.mock("../../src/pages/editor/components/organisms/Timeline", () => region("Timeline"));
vi.mock("../../src/pages/editor/components/organisms/PreviewStage", () => region("PreviewStage"));
vi.mock("../../src/pages/editor/components/molecules/FileChip", () => region("FileChip"));
vi.mock("../../src/pages/editor/components/molecules/FloatingTools", () => region("FloatingTools"));
vi.mock("../../src/pages/editor/components/molecules/ActionChip", () => region("ActionChip"));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: async (command: string, args: Record<string, any>) => {
  if (command === "set_document_session") page.session = args.session;
  if (command === "resolve_mcp_request") page.responses.set(args.id, args.response);
  return null;
} }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async (_: string, handler: typeof page.sendRequest) => { page.sendRequest = handler; return () => {}; } }));
vi.mock("../../src/ipc/recoveryFiles.ts", () => ({
  recoveryFiles: { read: () => page.recovery.read(), write: (contents: string) => page.recovery.write(contents), clear: () => page.recovery.clear() },
}));
vi.mock("../../src/ipc/documentWatch.ts", () => ({
  documentWatch: { start: async () => {}, stop: async () => {}, onChange: async (handler: () => void) => { page.notifyChange = handler; return () => {}; } },
}));
vi.mock("../../src/ipc/documentFiles.ts", () => ({
  documentFiles: { pickOpen: async () => page.openPath, read: async (file: string) => page.files.get(file)! },
}));

const noRecovery: RecoveryFileAccess = { read: async () => null, write: async () => {}, clear: async () => {} };

/**
 * 編集画面全体を描画する。`files` はディスク上のファイルの代わりで、`open` で開き（ショートカットで開くと最初のファイルになる）、`changeOutside` で外部から書き換える。
 * `recovery` は、起動時に読む復元データの置き場所の代わり。
 */
export async function openEditorPage(files: Record<string, string> = {}, recovery = noRecovery) {
  // `press` は Ctrl でショートカットを送るので、テストを動かす OS によらず Mac 以外として扱わせる。
  vi.stubGlobal("navigator", { platform: "Linux" });
  page.props = {};
  page.recovery = recovery;
  page.files = new Map(Object.entries(files));
  page.openPath = Object.keys(files)[0] ?? "";
  const view = await mount(() => <EditorPage />);
  const inside = (className: string) => view.all((element) => element.props.className === className)[0]?.descendants ?? [];
  return {
    ...view,
    /** 領域が最後に受け取った値。 */
    get props() { return page.props; },
    /** 画面に出ている領域の要素。 */
    region: (name: string) => view.all((element) => element.props["data-region"] === name)[0],
    /** `className` の要素の中に、上から順に置かれている領域の名前。 */
    regionsIn: (className: string): string[] => inside(className).flatMap((element) => element.props["data-region"] ?? []),
    open: (file: string) => view.act(() => { page.openPath = file; return page.props.FileChip.onOpen(); }),
    /** 画面で押したショートカットのキー。 */
    press: (key: string, modifiers: Partial<Pick<KeyboardEvent, "ctrlKey" | "shiftKey">> = {}) => view.act(() => {
      window.dispatchEvent(Object.assign(new Event("keydown", { cancelable: true }), { key, code: key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...modifiers }));
    }),
    /** 開いている文書に MCP の要求を送り、応答を返す。 */
    request: async (method: string, args: object = {}) => {
      const id = crypto.randomUUID();
      await view.act(() => page.sendRequest({ payload: { id, method, args, documentSessionId: page.session.documentSessionId } }));
      return page.responses.get(id);
    },
    changeOutside: (file: string, contents: string) => view.act(() => { page.files.set(file, contents); page.notifyChange(); }),
  };
}
