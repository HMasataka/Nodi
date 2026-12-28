import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { act, type ComponentType, Fragment, type ReactNode, StrictMode } from "react";

/**
 * フックを React で実際に動かし、状態の更新と effect の結果まで確かめるためのヘルパー。
 * フックは何も描かないので、React が触る最小限の DOM だけを用意する。
 */
export async function renderHook<T>(useHook: () => T, { strict = false }: { strict?: boolean } = {}) {
  const view = globalThis as Record<string, unknown>;
  view.IS_REACT_ACT_ENVIRONMENT = true;
  const events = { addEventListener() {}, removeEventListener() {} };
  view.window ??= { ...events, HTMLIFrameElement: class {} };
  const ownerDocument = { nodeType: 9, activeElement: null, defaultView: view.window, ...events };
  const container = { nodeType: 1, tagName: "DIV", namespaceURI: "http://www.w3.org/1999/xhtml", ownerDocument, ...events };
  const root = createRoot(container as unknown as Element);
  let current!: T;
  function Harness(): ReactNode { current = useHook(); return null; }
  const Wrapper: ComponentType<{ children: ReactNode }> = strict ? StrictMode : Fragment;
  await act(async () => { root.render(<Wrapper><Harness /></Wrapper>); });
  return {
    get current() { return current; },
    act: async (action: () => unknown) => { await act(async () => { await action(); }); },
    unmount: async () => { await act(async () => { root.unmount(); }); },
  };
}

/** フックを 1 回だけ描画して結果を返す。effect は動かず、状態を更新しても描き直さない。ref に書かれる値だけを確かめるときに使う。 */
export function renderHookOnce<T>(useHook: () => T): T {
  let current!: T;
  function Harness(): ReactNode { current = useHook(); return null; }
  renderToStaticMarkup(<Harness />);
  return current;
}
