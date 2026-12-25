/** 受け取った例外を、利用者に見せる文にする。Tauri のコマンドは失敗の理由を `Error` ではなく文字列で返す。 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
