interface Node {
  type: string;
  name?: string;
  body?: Node | Node[];
  callee?: { type: string; property?: { name?: string } };
  arguments?: Node[];
}

interface RuleContext {
  report(descriptor: { node: unknown; message: string }): void;
  sourceCode: { getCommentsInside(node: unknown): unknown[] };
}

const MESSAGE = "失敗を黙って捨てないでください。画面のエラー表示や Result で知らせます。知らせなくてよいときは、その理由を中にコメントで書いてください";

/** 失敗を捨てる `catch {}`・`.catch(() => {})`・`.catch(() => undefined)` を止める。中に理由のコメントがあるものは許す。 */
export default {
  meta: { name: "nodi-catch" },
  rules: {
    "no-empty-catch": {
      create(context: RuleContext) {
        function check(handler: Node) {
          const body = handler.body as Node;
          const empty = body.type === "BlockStatement" ? (body.body as Node[]).length === 0 : body.name === "undefined";
          if (empty && context.sourceCode.getCommentsInside(handler).length === 0) context.report({ node: handler, message: MESSAGE });
        }
        return {
          CatchClause: check,
          CallExpression({ callee, arguments: [handler] = [] }: Node) {
            const isHandler = handler?.type === "ArrowFunctionExpression" || handler?.type === "FunctionExpression";
            if (callee?.type === "MemberExpression" && callee.property?.name === "catch" && isHandler) check(handler);
          },
        };
      },
    },
  },
};
