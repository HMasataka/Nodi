import assert from "node:assert/strict";
import { createRoot } from "react-dom/client";
import { vi } from "vitest";
import { act, type ReactNode } from "react";

/** React が使う最小限の DOM の要素。位置や伝わり方は持たないので、操作は部品に渡したイベントの処理を直接呼んで進める。 */
export class FakeElement extends EventTarget {
  nodeType = 1; namespaceURI = "http://www.w3.org/1999/xhtml"; style = { setProperty() {} }; childNodes: FakeElement[] = [];
  textContent = ""; attributes: Record<string, string> = {}; parentNode: FakeElement | null = null;
  constructor(readonly tagName: string, readonly ownerDocument: FakeDocument) { super(); }
  get nodeName() { return this.tagName; }
  get options() { return this.childNodes; }
  appendChild(child: FakeElement) { child.parentNode?.removeChild(child); child.parentNode = this; this.childNodes.push(child); return child; }
  insertBefore(child: FakeElement, before: FakeElement) {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.splice(this.childNodes.indexOf(before), 0, child);
    return child;
  }
  removeChild(child: FakeElement) { this.childNodes = this.childNodes.filter((node) => node !== child); child.parentNode = null; return child; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  setAttributeNS(_: string, name: string, value: string) { this.attributes[name] = value; }
  removeAttribute(name: string) { delete this.attributes[name]; }
  hasAttribute(name: string) { return name in this.attributes; }
  focus() { this.ownerDocument.activeElement = this; }
  select() {}
  scrollIntoView() {}
  /** フォーカスを外し、部品の onBlur を呼ぶ。 */
  blur() {
    if (this.ownerDocument.activeElement !== this) return;
    this.ownerDocument.activeElement = null;
    this.props.onBlur?.({ currentTarget: this, target: this });
  }
  /** `.クラス名` の形だけを探せる。 */
  querySelector(selector: string) { return this.descendants.find((element) => element.props.className?.split(" ").includes(selector.slice(1))) ?? null; }
  /** 部品に渡した値とイベントの処理。 */
  get props(): Record<string, any> {
    const key = Object.getOwnPropertyNames(this).find((name) => name.startsWith("__reactProps$"));
    return key ? (this as unknown as Record<string, any>)[key] : {};
  }
  get descendants(): FakeElement[] { return this.childNodes.flatMap((child) => [child, ...(child.descendants ?? [])]); }
}

/**
 * React が要素に付ける内部の参照を、列挙されないようにする。
 * 参照の先は画面全体につながっているので、要素どうしを比べる assert が失敗すると、差分を文字にするだけでメモリを使い切る。
 */
function hideReactInternals(elements: FakeElement[]) {
  for (const element of elements) {
    for (const key of Object.keys(element).filter((name) => name.startsWith("__react"))) Object.defineProperty(element, key, { enumerable: false });
  }
}

type FakeDocument = EventTarget & { activeElement: FakeElement | null };

/** 部品を描画し、名前（aria-label）で要素を探して操作する。 */
export async function mount(render: () => ReactNode) {
  const view = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  const page = Object.assign(new EventTarget(), { nodeType: 9, activeElement: null, defaultView: view }) as unknown as FakeDocument & Record<string, unknown>;
  const create = (tag: string) => new FakeElement(tag, page);
  Object.assign(page, { createElement: create, createElementNS: (_: string, tag: string) => create(tag), createTextNode: () => Object.assign(create("#text"), { nodeType: 3 }) });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("window", view);
  vi.stubGlobal("document", page);
  vi.stubGlobal("HTMLElement", FakeElement);
  const container = create("div");
  const root = createRoot(container as unknown as Element);
  const run = async (action: () => unknown) => {
    await act(async () => { await action(); });
    hideReactInternals([container, ...container.descendants]);
  };
  const update = () => run(() => { root.render(render()); });
  await update();
  const labelled = (label: string) => container.descendants.filter((element) => element.props["aria-label"] === label);
  return {
    update,
    all: (match: (element: FakeElement) => boolean) => container.descendants.filter(match),
    has: (label: string) => labelled(label).length > 0,
    button: (text: string) => { const found = container.descendants.find((element) => element.tagName === "button" && element.textContent === text); assert.ok(found, `ボタンがありません: ${text}`); return found; },
    get: (label: string) => { const found = labelled(label)[0]; assert.ok(found, `要素がありません: ${label}`); return found; },
    act: run,
  };
}

/** 部品のイベントの処理に渡す、既定の動作と伝わりを記録するイベント。 */
export function fakeEvent(target: FakeElement, values: Record<string, unknown> = {}) {
  const event = { currentTarget: target, target, nativeEvent: {}, defaultPrevented: false, preventDefault() { event.defaultPrevented = true; }, stopPropagation() {}, ...values };
  return event;
}
