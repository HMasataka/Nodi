import { Field } from "@/pages/editor/components/atoms/Field";
import { solidTextColor } from "@/document/fill.ts";
import { type MouseEvent, useMemo, useState } from "react";

import { ColorField } from "@/pages/editor/components/molecules/ColorField";
import { ContentEditor } from "@/pages/editor/components/atoms/ContentEditor";
import { FontPickerField } from "@/pages/editor/components/molecules/FontPicker";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { matchTextMarkKey } from "@/pages/editor/shortcuts.ts";
import { NumberField } from "@/pages/editor/components/atoms/NumberField";
import { Overridable } from "@/pages/editor/components/atoms/Overridable";
import { TextStyleEditor } from "@/pages/editor/components/molecules/TextStyleEditor";
import type { VariableBindings } from "@/pages/editor/components/molecules/VariableBinding";
import { graphemeBoundaries, graphemeSegments } from "@/document/textLayout";
import { rangeHasMark, remapTextMarks } from "@/document/textMarks";
import type { TextMarkPatch, TextMarkRangeEdit, TextNode, TextStyle, TextStylePatch } from "@/document/types";

interface TextAppearanceProps {
  node: TextNode;
  /** 文書に埋め込んだフォントのファミリ名。書体の候補に並べる。 */
  fontFamilies?: readonly string[];
  onTextContent(content: string): void;
  onTextStyle(style: TextStylePatch): void;
  onTextMarkRange(edit: TextMarkRangeEdit): void;
  binding?: VariableBindings;
}

export function TextAppearance({ node, fontFamilies, onTextContent, onTextStyle, onTextMarkRange, binding }: TextAppearanceProps) {
  const [draft, setDraft] = useState(node.content);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [source, setSource] = useState(node.content);
  // 外から本文が変わったら、下書きを新しい本文に置き換え、選択範囲を本文に収める。
  if (source !== node.content) {
    setSource(node.content);
    setDraft(node.content);
    setSelection({ start: Math.min(selection.start, node.content.length), end: Math.min(selection.end, node.content.length) });
  }

  const marks = useMemo(() => remapTextMarks(node.content, draft, node.marks ?? []), [node.content, node.marks, draft]);
  const boundaries = useMemo(() => graphemeBoundaries(draft), [draft]);
  const canStyle = selection.start < selection.end && selection.end <= draft.length && boundaries.has(selection.start) && boundaries.has(selection.end);
  const baseWeight = node.style.fontWeight;
  const bold = canStyle && rangeHasMark(marks, selection.start, selection.end, (mark) => (mark?.fontWeight ?? baseWeight) >= 600);
  const underline = canStyle && rangeHasMark(marks, selection.start, selection.end, (mark) => mark?.underline === true);
  const strikethrough = canStyle && rangeHasMark(marks, selection.start, selection.end, (mark) => mark?.strikethrough === true);
  const code = canStyle && rangeHasMark(marks, selection.start, selection.end, (mark) => mark?.code === true);
  const first = marks.find((mark) => mark.start <= selection.start && mark.end > selection.start);
  // ルビはひとまとまりの範囲に付くので、選択範囲に最初にかかる範囲のルビを出す。
  const ruby = canStyle ? marks.find((mark) => mark.ruby !== undefined && mark.start < selection.end && selection.start < mark.end)?.ruby ?? "" : "";
  // 選択範囲でそろっている値。そろっていなければ本文の値を出す。
  function rangeValue<Key extends "color" | "fontSize" | "fontFamily">(key: Key): TextStyle[Key] {
    const base = node.style[key];
    const value = (first?.[key] ?? base) as TextStyle[Key];
    return canStyle && rangeHasMark(marks, selection.start, selection.end, (mark) => (mark?.[key] ?? base) === value) ? value : base;
  }

  function apply(patch: TextMarkPatch) {
    if (!canStyle) return;
    onTextMarkRange({ content: draft, start: selection.start, end: selection.end, patch });
  }

  function toggleBold() {
    // 要素の太さがもともと太字なら、装飾を外しても細くならないので、標準の太さを付ける。
    const regular = baseWeight >= 600 ? 400 : null;
    apply({ fontWeight: bold ? regular : 700 });
  }

  // ボタンを押しても本文の選択範囲を失わないよう、押した時点でフォーカスを移さない。
  const keepSelection = { onMouseDown: (event: MouseEvent) => event.preventDefault() };
  return <>
    {/* 本文と装飾範囲は一組で上書きする（装飾範囲は本文の位置に結び付く）。 */}
    <Overridable paths={["content", "marks"]}>
    <ContentEditor value={draft}
      onChange={(value, start, end) => { setDraft(value); setSelection({ start, end }); }}
      onSelect={(start, end) => setSelection({ start, end })}
      onBlur={() => { if (draft !== node.content) onTextContent(draft); }}
      onKeyDown={(event) => {
        // ⌘B・⌘U（Windows・Linux では Ctrl）で選択範囲の太字・下線を切り換える。
        const mark = matchTextMarkKey(event);
        if (!mark || !canStyle) return;
        event.preventDefault();
        if (mark === "bold") toggleBold();
        else apply({ underline: !underline });
      }} />
    </Overridable>
    <TextStyleEditor node={node} fontFamilies={fontFamilies} onChange={onTextStyle} binding={binding} />
    <div className="text-mark-controls" role="group" aria-label="選択範囲の装飾">
      <div className="text-mark-row">
        <span className="text-mark-caption">{canStyle ? `選択範囲（${graphemeSegments(draft.slice(selection.start, selection.end)).length} 文字）` : "選択範囲"}</span>
        <IconButton icon="bold" label="太字" pressed={bold} disabled={!canStyle} {...keepSelection}
          onClick={toggleBold} />
        <IconButton icon="underline" label="下線" pressed={underline} disabled={!canStyle} {...keepSelection}
          onClick={() => apply({ underline: !underline })} />
        <IconButton icon="strikethrough" label="取り消し線" pressed={strikethrough} disabled={!canStyle} {...keepSelection}
          onClick={() => apply({ strikethrough: !strikethrough })} />
        <IconButton icon="code" label="コード" pressed={code} disabled={!canStyle} {...keepSelection}
          onClick={() => apply({ code: !code })} />
      </div>
      <div className="text-mark-field">
        <Field key={`${selection.start}:${selection.end}:${ruby}`} className="is-wide-label" label="ルビ" value={ruby} disabled={!canStyle} onCommit={(value) => apply({ ruby: value.trim() || null })} />
        <IconButton icon="reset" label="選択範囲のルビを外す" disabled={!canStyle} {...keepSelection} onClick={() => apply({ ruby: null })} />
      </div>
      <div className="text-mark-field">
        <FontPickerField label="書体" value={rangeValue("fontFamily")} families={fontFamilies} disabled={!canStyle} onChange={(fontFamily) => apply({ fontFamily })} />
        <IconButton icon="reset" label="選択範囲の書体を戻す" disabled={!canStyle} {...keepSelection} onClick={() => apply({ fontFamily: null })} />
      </div>
      <div className="text-mark-field">
        <NumberField key={`${selection.start}:${selection.end}`} className="is-wide-label" label="サイズ" range={{ above: 0 }} value={rangeValue("fontSize")} disabled={!canStyle}
          onCommit={(fontSize) => apply({ fontSize })} />
        <IconButton icon="reset" label="選択範囲のサイズを戻す" disabled={!canStyle} {...keepSelection} onClick={() => apply({ fontSize: null })} />
      </div>
      <div className="text-mark-field">
        <ColorField key={`${selection.start}:${selection.end}`} label="文字色" value={solidTextColor(rangeValue("color"))} fallback={solidTextColor(node.style.color)}
          disabled={!canStyle} onChange={(value) => apply({ color: value })} />
        <IconButton icon="reset" label="選択範囲の文字色を戻す" disabled={!canStyle} {...keepSelection} onClick={() => apply({ color: null })} />
      </div>
      {!canStyle && <p className="property-help">本文から文字を選択してください</p>}
    </div>
  </>;
}
