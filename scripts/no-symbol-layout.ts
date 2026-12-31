interface Node {
  type: string;
  value?: unknown;
  expression?: Node;
  parent?: Node;
}

interface RuleContext {
  report(descriptor: { node: unknown; message: string }): void;
}

// 操作の図柄に見える文字。記号の形・大きさ・重心は書体で変わるので、アイコンの部品やパスで描く。
const SYMBOLS = "＋−×✕✖✓✔☰⋯⋮▲▼◀▶△▽◁▷▾▸◂▴←→↑↓⌄⌃↗↕●○■□◆◇★☆✦◎◉▣▤◧⌕";
const SYMBOL_ICON = new RegExp(`^[${SYMBOLS}\\s]+$|^[${SYMBOLS}]\\s|\\s[${SYMBOLS}]$`, "u");
// 前後の空白、続けた空白、全角の空白は、位置合わせに使われている。
const SPACED_POSITION = /^\s|\s$|[ \u00a0]{2,}|[\u00a0\u3000]/u;

/** 表示する文字が、アイコンの代わりの記号か、位置合わせの空白を含むなら、その理由を返す。 */
export function layoutIssue(content: string): string | null {
  if (SYMBOL_ICON.test(content)) return `文字記号をアイコンの代わりにせず、アイコンの部品かパスで描いてください: ${JSON.stringify(content)}`;
  // 段落の改行は空白に数えない。
  return content.split("\n").some((line) => SPACED_POSITION.test(line)) ? `空白で位置を合わせず、要素を分けて間隔や余白で離してください: ${JSON.stringify(content)}` : null;
}

/** 画面の要素の中に直接書いた文字を調べる。操作の説明（aria-label など）は対象にしない。 */
export default {
  meta: { name: "nodi-ui" },
  rules: {
    "no-symbol-layout": {
      create(context: RuleContext) {
        function check(node: Node, content: string) {
          const issue = content === "" ? null : layoutIssue(content);
          if (issue) context.report({ node, message: issue });
        }
        return {
          // JSX の書式の改行と字下げは表示されないので除く。
          JSXText(node: Node) { check(node, (node.value as string).trim()); },
          JSXExpressionContainer(node: Node) {
            const literal = node.expression?.type === "Literal" ? node.expression.value : undefined;
            if (typeof literal === "string" && node.parent?.type !== "JSXAttribute") check(node, literal);
          },
        };
      },
    },
  },
};
