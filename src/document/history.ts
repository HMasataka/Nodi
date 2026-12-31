import type { Document } from "@/document/types.ts";
import { pruneDeletedAssets } from "@/document/deletedAssets.ts";
import { pruneInteractions } from "@/document/interactions.ts";

export interface DocumentRevision {
  id: string;
  parentId: string | null;
  document: Document;
}

export interface RevisionSummary {
  id: string;
  parentId: string | null;
  isCurrent: boolean;
  isSaved: boolean;
}

export interface DocumentHistory {
  /** 元に戻す先の時点の ID。最後のものが1つ前。 */
  past: string[];
  presentRevisionId: string;
  /** やり直す先の時点の ID。最初のものが1つ後。 */
  future: string[];
  revisions: ReadonlyMap<string, DocumentRevision>;
  /** 最後に保存した文書。保存中の操作の途中の文書など、どの時点のものでもないことがある。 */
  saved: Document | null;
  /** 今の時点の文書。 */
  present: Document;
  /** 保存した文書の時点の ID。保存した文書がどの時点のものでもなければ null。 */
  savedRevisionId: string | null;
}

/** 文書を ID から、保存した時点を保存した文書から求めて、履歴を組み立てる。履歴を変えるときは必ずこれを通し、文書と ID を食い違わせない。 */
function historyAt({ past, presentRevisionId, future, revisions, saved }: Omit<DocumentHistory, "present" | "savedRevisionId">): DocumentHistory {
  const present = revisions.get(presentRevisionId)!;
  const savedRevision = present.document === saved ? present : [...revisions.values()].reverse().find((revision) => revision.document === saved);
  return { past, presentRevisionId, future, revisions, saved, present: present.document, savedRevisionId: savedRevision?.id ?? null };
}

export function createHistory(document: Document, saved = false): DocumentHistory {
  const id = `rev_${crypto.randomUUID()}`;
  return historyAt({ past: [], presentRevisionId: id, future: [], revisions: new Map([[id, { id, parentId: null, document }]]), saved: saved ? document : null });
}

/** 編集した文書を履歴に足す。その編集で使われなくなった削除済みの色と変数、指す先がなくなった操作の指定は、ここで外す。 */
export function commit(history: DocumentHistory, edited: Document): DocumentHistory {
  if (edited === history.present) return history;
  const document = pruneInteractions(pruneDeletedAssets(edited));
  const id = `rev_${crypto.randomUUID()}`;
  const revisions = new Map(history.revisions);
  revisions.set(id, { id, parentId: history.presentRevisionId, document });
  return historyAt({ ...history, past: [...history.past, history.presentRevisionId], presentRevisionId: id, future: [], revisions });
}

export function undo(history: DocumentHistory): DocumentHistory {
  if (history.past.length === 0) return history;
  return historyAt({ ...history, past: history.past.slice(0, -1), presentRevisionId: history.past[history.past.length - 1], future: [history.presentRevisionId, ...history.future] });
}

export function redo(history: DocumentHistory): DocumentHistory {
  if (history.future.length === 0) return history;
  const [next, ...future] = history.future;
  return historyAt({ ...history, past: [...history.past, history.presentRevisionId], presentRevisionId: next, future });
}

/** `document` を保存した文書として記録する。どの時点のものでもない文書なら、同じ文書を確定したときにその時点を保存済みにする。 */
export function markSaved(history: DocumentHistory, document = history.present): DocumentHistory {
  return historyAt({ ...history, saved: document });
}

export function isDirty(history: DocumentHistory, preview = history.present): boolean {
  return history.saved !== preview;
}

export function listRevisions(history: DocumentHistory): RevisionSummary[] {
  return Array.from(history.revisions.values(), (revision) => ({
    id: revision.id,
    parentId: revision.parentId,
    isCurrent: revision.id === history.presentRevisionId,
    isSaved: revision.id === history.savedRevisionId,
  }));
}

export function getRevision(history: DocumentHistory, id: string): DocumentRevision | undefined {
  const revision = history.revisions.get(id);
  return revision ? { ...revision, document: structuredClone(revision.document) } : undefined;
}
