// 日本語などの変換中に押したキーか。変換を確定する Enter や取り消す Esc は、入力欄やメニューの操作に使わない。
// 修正前の WebKit（macOS の WebView）は、変換を確定する Enter を変換が終わった後（isComposing が false）に届けるので、変換中のキーを表す keyCode 229 も見る。
// https://bugs.webkit.org/show_bug.cgi?id=165004
export function isComposingKey(event: Pick<KeyboardEvent, "isComposing" | "keyCode">): boolean {
  return event.isComposing || event.keyCode === 229;
}
