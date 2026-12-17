import { invoke } from "@tauri-apps/api/core";

/** 編集画面の WebView 全体を、OS の WebView の撮影機能で PNG にする。対応していない OS ではエラーになる。 */
export function captureWebview() {
  return invoke<ArrayBuffer>("capture_webview");
}
