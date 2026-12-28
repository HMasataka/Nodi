interface Node {
  type: string;
  value?: unknown;
  callee?: { type: string; object?: { name?: string }; property?: { name?: string } };
  arguments?: Node[];
  parent?: Node;
}

interface RuleContext {
  report(descriptor: { node: unknown; message: string }): void;
}

const SOURCE_PATH = /^(?:\.{0,2}\/)*src(?:\/|$)/;
const MESSAGE = "テストで画面のソースを文字列として読まないでください。描画や操作の結果を確かめます（tests/README.md）";

/** `import`・`vi.mock`・`ssrLoadModule` のように、パスをモジュールとして読み込む場所か。 */
function loadsModule(literal: Node): boolean {
  const { parent } = literal;
  if (!parent) return false;
  if (/^(?:Import|Export|TSImport|TSLiteralType)/.test(parent.type)) return true;
  if (parent.type !== "CallExpression" || parent.arguments?.[0] !== literal) return false;
  return parent.callee?.object?.name === "vi" || parent.callee?.property?.name === "ssrLoadModule";
}

/** ソースのファイルやフォルダを指すパスを、モジュールの読み込み以外で書いたら止める。読み方（readFile・URL・join など）は問わない。 */
export default {
  meta: { name: "nodi-tests" },
  rules: {
    "no-source-text": {
      create(context: RuleContext) {
        function check(node: Node, path: string) {
          const readsText = path.includes("?raw") || !loadsModule(node);
          if (SOURCE_PATH.test(path) && !path.endsWith(".css") && readsText) context.report({ node, message: MESSAGE });
        }
        return {
          Literal(node: Node) { if (typeof node.value === "string") check(node, node.value); },
          TemplateElement(node: Node) { check(node, (node.value as { raw: string }).raw); },
        };
      },
    },
  },
};
