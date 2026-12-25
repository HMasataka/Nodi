/** 入力の検証で見つかった問題。`path` は問題のある位置（文書や引数の最上位から順にたどるキー）。 */
export interface ValidationIssue {
  message: string;
  path?: readonly (PropertyKey | { readonly key: PropertyKey })[];
}

/** 問題の一覧を、1行に1つずつ「位置: 理由」の形の文にする。 */
export function describeIssues(issues: readonly ValidationIssue[]): string {
  return issues.map((issue) => {
    const path = (issue.path ?? []).map((segment) => String(typeof segment === "object" ? segment.key : segment)).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  }).join("\n");
}
