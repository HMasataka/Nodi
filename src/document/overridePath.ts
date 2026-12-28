import type { DocumentNode } from "@/document/types.ts";

/** インスタンスのオーバーライドのキーで、入れ子のインスタンスの子を指すときの区切り。要素の ID には使えない。 */
export const OVERRIDE_PATH_SEPARATOR = "/";

/**
 * 種類ごとの、上書きできない属性。これ以外の属性はすべて上書きできる。
 * 新しい属性を足すときは、上書きできるか、ここで除くかを決める（tests/override-attributes.test.ts が確かめる）。
 */
export const OVERRIDE_EXCLUDED_KEYS: Record<DocumentNode["type"], readonly string[]> = {
  frame: ["id", "type", "children", "slot"],
  rectangle: ["id", "type", "isMask"],
  ellipse: ["id", "type", "isMask"],
  path: ["id", "type"],
  text: ["id", "type"],
  image: ["id", "type"],
  icon: ["id", "type"],
  instance: ["id", "type", "componentRef", "overrides", "slots"],
  // メモはコンポーネントの中に置けないので、上書きの対象にならない。
  note: ["id", "type", "name", "content", "exportable"],
};

/** 中の属性ごとに重ねるオブジェクトの属性パス。それ以外の値は丸ごと置き換える。 */
export const MERGED_OVERRIDE_PATHS: ReadonlySet<string> = new Set(["style", "style.stroke", "style.border", "style.filters", "variableRefs"]);

// 保存形式（省略あり）と内部モデルの両方で使えるよう、たどるのに要る項目だけを見る。
interface PathNode { id: string; type: string }

function findInTree<N extends PathNode>(node: N, id: string): N | undefined {
  if (node.id === id) return node;
  if (node.type !== "frame") return undefined;
  for (const child of (node as unknown as { children: N[] }).children) {
    const found = findInTree(child, id);
    if (found) return found;
  }
  return undefined;
}

/**
 * オーバーライドのキー（`子のID` または `入れ子のインスタンスID/子のID/…`）が指す要素を、定義のツリーから探す。
 * 途中の段はインスタンスでなければならず、次の段はそのインスタンスの定義の中から探す。見つからなければ undefined。
 */
export function overrideTarget<N extends PathNode>(root: N, key: string, definitionOf: (componentRef: string) => N | undefined): N | undefined {
  let scope: N | undefined = root;
  let target: N | undefined;
  for (const segment of key.split(OVERRIDE_PATH_SEPARATOR)) {
    if (!scope || segment === "") return undefined;
    target = findInTree(scope, segment);
    if (!target) return undefined;
    scope = target.type === "instance" ? definitionOf((target as unknown as { componentRef: string }).componentRef) : undefined;
  }
  return target;
}

/** 外側のオーバーライドのうち、入れ子のインスタンス `instanceId` の中を指すものを、そのインスタンスから見たキーに直して返す。 */
export function scopedOverrides<T>(overrides: Record<string, T>, instanceId: string): Record<string, T> {
  const prefix = instanceId + OVERRIDE_PATH_SEPARATOR;
  return Object.fromEntries(Object.entries(overrides).flatMap(([key, value]) => key.startsWith(prefix) ? [[key.slice(prefix.length), value]] : []));
}

/**
 * オーバーライドのキーが、どこかの段で定義のルート（入れ子のインスタンスの定義のルートを含む）を指すか。
 * 定義のルートの位置・大きさ・見た目はインスタンス自身の属性で決めるので、上書きでは指せない。
 */
export function pointsToDefinitionRoot<N extends PathNode>(root: N, key: string, definitionOf: (componentRef: string) => N | undefined): boolean {
  let scope: N | undefined = root;
  for (const segment of key.split(OVERRIDE_PATH_SEPARATOR)) {
    if (!scope) return false;
    if (scope.id === segment) return true;
    const target: N | undefined = findInTree(scope, segment);
    scope = target?.type === "instance" ? definitionOf((target as unknown as { componentRef: string }).componentRef) : undefined;
  }
  return false;
}
