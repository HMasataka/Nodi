import type { Page } from "@/document/types.ts";
import { useRef } from "react";
import { EXPORT_FORMATS, type ExportFormat } from "@/export/saveExport.ts";

import type { DocumentNode } from "@/document/types";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import type { LayerDirection } from "@/document/commands/index.ts";
import { LayerIcon } from "@/pages/editor/components/atoms/LayerIcon";
import { NameEditor } from "@/pages/editor/components/atoms/NameEditor";
import { noteLabel } from "@/document/notes.ts";
import type { PopoverPlacement } from "@/pages/editor/hooks/usePopover.ts";
import { flipShortcutLabel, shortcutLabel } from "@/pages/editor/shortcuts.ts";
import type { InspectorProps, OverrideEditing } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { Menu, type MenuEntry } from "@/pages/editor/components/molecules/Menu";

const KIND_LABELS: Record<DocumentNode["type"], string> = {
  frame: "フレーム", text: "テキスト", image: "画像", rectangle: "矩形", ellipse: "楕円", path: "パス", icon: "アイコン", instance: "インスタンス", note: "メモ",
};

// 見出しの「⋯」メニュー。編集のたびには使わない操作をまとめる。フレームだけが持つ操作は、ほかの種類では押せなくする。
/** @internal */
export function moreMenuEntries(node: DocumentNode, selectedCount: number, exporting: ExportFormat | null, actions: {
  rename(): void; duplicate(): void; remove(): void; reorder(direction: LayerDirection): void; createComponent(): void; exportFrame(format: ExportFormat): void; copyId(): void; toggleVisible?(): void;
  flip?(axis: "x" | "y"): void; annotate?(): void; moveToPage?: { pages: readonly Page[]; move(id: string): void };
}): MenuEntry[] {
  // メモはデザインの要素ではないので反転しない。
  const canFlip = Boolean(actions.flip) && node.type !== "note";
  const isFrame = node.type === "frame";
  return [
    // メモは本文の1行目を名前の代わりに出すので、名前を変えない。
    { type: "item", label: "名前を変更", disabled: node.type === "note", onSelect: actions.rename },
    // メモはそれ自体が注記の役割を持つので、注記を付けない。注記は1つの要素ごとに書く。
    { type: "item", label: "注記を付ける", disabled: !actions.annotate || node.type === "note" || selectedCount > 1, onSelect: () => actions.annotate?.() },
    { type: "item", label: "複製", onSelect: actions.duplicate },
    { type: "item", label: node.visible ? "隠す" : "表示する", shortcut: shortcutLabel("toggleVisible"), disabled: !actions.toggleVisible, onSelect: () => actions.toggleVisible?.() },
    { type: "item", label: selectedCount > 1 ? "選択中を削除" : "削除", onSelect: actions.remove },
    { type: "separator" },
    { type: "item", label: "最前面へ", onSelect: () => actions.reorder("front") },
    { type: "item", label: "最背面へ", onSelect: () => actions.reorder("back") },
    { type: "separator" },
    { type: "item", label: "左右に反転", shortcut: flipShortcutLabel("x"), disabled: !canFlip, onSelect: () => actions.flip?.("x") },
    { type: "item", label: "上下に反転", shortcut: flipShortcutLabel("y"), disabled: !canFlip, onSelect: () => actions.flip?.("y") },
    { type: "separator" },
    ...(actions.moveToPage && actions.moveToPage.pages.length > 0
      ? [...actions.moveToPage.pages.map(({ id, name }): MenuEntry => ({ type: "item", label: `「${name}」へ移す`, onSelect: () => actions.moveToPage?.move(id) })), { type: "separator" } as const] : []),
    { type: "item", label: "コンポーネントを作成", disabled: !isFrame, onSelect: actions.createComponent },
    ...(["png", "svg"] as const).map((format): MenuEntry => ({ type: "item", label: `${EXPORT_FORMATS[format].label} ${exporting === format ? "を生成中…" : "に書き出す"}`, disabled: !isFrame || exporting !== null, onSelect: () => actions.exportFrame(format) })),
    { type: "separator" },
    { type: "item", label: "ID をコピー", onSelect: actions.copyId },
    { type: "note", content: <code className="node-id">{node.id}</code> },
  ];
}

// 「⋯」メニューは、プロパティの列からはみ出さないよう、ボタンの右端にそろえて下に開く。
/** @internal */
export function belowAlignedEnd(opener: HTMLElement): PopoverPlacement {
  const rect = opener.getBoundingClientRect();
  return { top: rect.bottom + 8, right: `calc(100vw - ${rect.right}px)` };
}

// 上書きの見出し。上の行でインスタンスへ戻り、その下に「テキストの上書き」のような種類と要素の名前を出す。右端でこの要素の上書きをすべて戻す。
export function OverrideHeading({ node, editing }: { node: DocumentNode; editing: OverrideEditing }) {
  const kind = `${KIND_LABELS[node.type]}の上書き`;
  return <div className="override-heading">
    <button type="button" className="override-heading-back" onClick={editing.onBack}><Icon name="chevronLeft" /><span>{editing.instanceName}</span></button>
    <div className="override-heading-title">
      <div className="override-heading-name">
        <span className="inspector-kind"><LayerIcon type={node.type} icon={node.type === "icon" ? node.icon : undefined} />{kind}</span>
        <span className="override-heading-node">{node.name}</span>
      </div>
      <IconButton size="small" icon="reset" label={`${node.name}の上書きをすべて戻す`} disabled={!editing.override || Object.keys(editing.override).length === 0} onClick={editing.onResetAll} />
    </div>
  </div>;
}

type ElementHeadingProps = Pick<InspectorProps, "onRename" | "onDuplicate" | "onDelete" | "onReorder" | "onCreateComponent" | "onExportFrame" | "exporting" | "onCopyId" | "onToggleVisible" | "onFlip" | "onAnnotation" | "moveToPage">;

// 要素の見出し。種類と名前を置き、右端に「⋯」メニューを置く。
export function ElementHeading({ node, selectedCount, onAnnotate, ...props }: ElementHeadingProps & { node: DocumentNode; selectedCount: number; onAnnotate(): void }) {
  const nameRef = useRef<HTMLInputElement>(null);
  return <div className="inspector-heading">
    <div className="inspector-title">
      <span className="inspector-kind"><LayerIcon type={node.type} icon={node.type === "icon" ? node.icon : undefined} />{KIND_LABELS[node.type]}</span>
      {node.type === "note" ? <span className="inspector-note-title">{noteLabel(node)}</span> : <>
        <label className="visually-hidden" htmlFor="node-name">名前</label>
        <NameEditor ref={nameRef} node={node} onRename={props.onRename} />
      </>}
    </div>
    <Menu label="要素の操作" fixedTo={belowAlignedEnd} entries={moreMenuEntries(node, selectedCount, props.exporting, {
      rename: () => { nameRef.current?.focus(); nameRef.current?.select(); },
      duplicate: props.onDuplicate, remove: props.onDelete, reorder: props.onReorder, createComponent: props.onCreateComponent, exportFrame: props.onExportFrame,
      copyId: () => props.onCopyId(node.id), toggleVisible: props.onToggleVisible, flip: props.onFlip,
      annotate: props.onAnnotation && onAnnotate, moveToPage: props.moveToPage,
    })} trigger={(trigger) => <IconButton {...trigger} icon="more" label="要素の操作" />} />
  </div>;
}
