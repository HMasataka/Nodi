/** 取り込むファイルの大きさ（バイト数）を確かめ、空か上限を超えていれば理由を返す。 */
export function fileSizeIssue(label: string, bytes: number, limit: number): string | null {
  if (bytes === 0) return `${label}のファイルが空です`;
  if (bytes > limit) return `${label}は ${limit / 1_000_000} MB 以下にしてください`;
  return null;
}
