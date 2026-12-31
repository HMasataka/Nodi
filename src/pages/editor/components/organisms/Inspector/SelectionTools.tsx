import { blurOnEnter } from "@/pages/editor/components/atoms/Field";
import type { InspectorProps } from "@/pages/editor/components/organisms/Inspector/inspectorProps.ts";
import { readNumber } from "@/pages/editor/numberInput.ts";
import { Section } from "@/pages/editor/components/organisms/Inspector/Section.tsx";
import { useDraft } from "@/pages/editor/hooks/useDraft.ts";

function SpacingInput({ value, onCommit }: { value: string; onCommit(spacing: number): void }) {
  const draft = useDraft(value, (raw) => {
    const spacing = readNumber(raw, { min: 0 });
    if (spacing !== null) onCommit(spacing);
  });
  return <input className="text-input" type="number" min="0" step="any" placeholder="px" {...draft} onKeyDown={blurOnEnter} />;
}

// 複数を選んでいるときの整列・図形の合成・間隔。見出しのすぐ下に置く。
export function SelectionTools({ selectedCount, onAlign, textIcon, onAlignTextIcon, spacing, onDistribute, combinable, onCombine }: Pick<InspectorProps, "onAlign" | "textIcon" | "onAlignTextIcon" | "spacing" | "onDistribute" | "combinable" | "onCombine"> & { selectedCount: number }) {
  return <Section id="selection" title={`${selectedCount} 個を選択中`}>
    {onAlign && <div className="alignment-actions" aria-label="選択要素の整列">
      {([ ["左", "left"], ["横中央", "centerX"], ["右", "right"], ["上", "top"], ["縦中央", "centerY"], ["下", "bottom"] ] as const).map(([label, alignment]) =>
        <button key={alignment} type="button" className="file-button" onClick={() => onAlign(alignment)}>{label}</button>)}
    </div>}
    {combinable && onCombine && <div className="alignment-actions" aria-label="選択した図形の合成">
      {([["合体", "union"], ["型抜き", "subtract"], ["交差", "intersect"]] as const).map(([label, operation]) =>
        <button key={operation} type="button" className="file-button" onClick={() => onCombine(operation)}>{label}</button>)}
    </div>}
    {selectedCount === 2 && textIcon && <div className="text-icon-actions" aria-label="文字とアイコンの整列">
      <div className="field-label">文字行とアイコン</div>
      {textIcon.error ? <p className="property-help">{textIcon.error}</p> : <>
        <p className="property-help">行ボックス中心 {Number(textIcon.measurement!.textY.toFixed(2))} px / アイコン中心 {Number(textIcon.measurement!.iconY.toFixed(2))} px</p>
        <p className="property-help">中心差 {Number(textIcon.measurement!.offset.toFixed(2))} px · アイコンを移動します</p>
        <button type="button" className="file-button" onClick={onAlignTextIcon}>行の中心にアイコンを揃える</button>
      </>}
    </div>}
    {selectedCount >= 3 && spacing && <div className="spacing-actions" aria-label="選択要素の間隔">
      <div className="field-label">要素間隔（px）</div>
      {spacing.error ? <p className="property-help">{spacing.error}</p> : (["x", "y"] as const).map((axis) => {
        const intervals = spacing[axis]?.intervals ?? [];
        const uniform = intervals.every(({ distance }) => Math.abs(distance - intervals[0].distance) < 1e-6);
        return <div key={axis} className="spacing-axis">
          <span>{axis === "x" ? "横" : "縦"}</span>
          <span className="spacing-values">{intervals.map(({ distance }) => Number(distance.toFixed(2))).join(" / ")} px</span>
          <button className="file-button" type="button" onClick={() => onDistribute?.(axis, "equal")}>均等</button>
          <label>{axis === "x" ? "横間隔を指定" : "縦間隔を指定"}
            <SpacingInput value={uniform && intervals[0].distance >= 0 ? String(Number(intervals[0].distance.toFixed(2))) : ""} onCommit={(value) => onDistribute?.(axis, value)} />
          </label>
        </div>;
      })}
    </div>}
  </Section>;
}
