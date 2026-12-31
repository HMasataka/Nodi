import type { ReactNode } from "react";

import type { PopoverPlacement } from "@/pages/editor/hooks/usePopover.ts";

import { fontFamilyLabel } from "@/pages/editor/fontFamilyLabel.ts";
import { Icon } from "@/pages/editor/components/atoms/Icon";
import { IconButton } from "@/pages/editor/components/atoms/IconButton";
import { Menu, type MenuEntry } from "@/pages/editor/components/molecules/Menu";
import type { Variable, VariableRefs, VariableTarget, VariableType } from "@/document/types";

/** 変数の値の表記。数値は既定のテーマの値、フォントは書体と太さ。 */
export function variableValueLabel(variable: Variable): string {
  return variable.type === "number" ? String(variable.value) : `${fontFamilyLabel(variable.family)} ${variable.weight}`;
}

/** 変数の選択肢。種類に合う変数を値とともに並べ、参照中の変数に印を付ける。参照しているときは末尾で参照を外せる。 */
export function variableMenuEntries(variables: readonly Variable[], type: VariableType, boundId: string | undefined, onBind: (id: string | null) => void): MenuEntry[] {
  const candidates = variables.filter((variable) => variable.type === type && !variable.deleted);
  return [
    ...candidates.map((variable): MenuEntry => ({ type: "item", label: variable.name, detail: variableValueLabel(variable), checked: variable.id === boundId, onSelect: () => onBind(variable.id) })),
    ...(boundId === undefined ? [] : [{ type: "separator" } as const, { type: "item", label: "参照を外す", onSelect: () => onBind(null) } as const]),
  ];
}

/** 入力欄から変数を参照するための、文書の変数と要素の参照と、参照を変える操作。 */
export interface VariableBindings {
  variables: readonly Variable[];
  refs?: VariableRefs;
  onBind(target: VariableTarget, id: string | null): void;
}

// 選択肢は欄の左端にそろえて 4px 下に開き、画面の右端からはみ出すときは左へ寄せる。
export function belowField(opener: HTMLElement): PopoverPlacement {
  const field = (opener.closest(".field, .variable-binding") ?? opener).getBoundingClientRect();
  return { top: field.bottom + 4, left: `max(8px, min(${field.left}px, calc(100vw - var(--popover-width) - 8px)))` };
}

interface VariableBindingProps {
  label: string;
  type: VariableType;
  variables?: readonly Variable[];
  /** 参照している変数の ID。 */
  boundId?: string;
  onBind?(id: string | null): void;
  /** 参照していないときの入力欄。 */
  children: ReactNode;
}

// 変数を参照できる入力欄。参照しているときは値の代わりに変数のアイコンと名前の札を出し、札から選択肢を開く。
// 参照していないときは入力欄の右端に変数のボタンを重ね（ポインターかフォーカスがあるときだけ出す）、そこから選択肢を開く。
export function VariableBinding({ label, type, variables = [], boundId, onBind, children }: VariableBindingProps) {
  const bound = boundId === undefined ? undefined : variables.find((variable) => variable.id === boundId);
  const candidates = variables.filter((variable) => variable.type === type && !variable.deleted);
  if (!onBind || (!bound && candidates.length === 0)) return <>{children}</>;
  const entries = variableMenuEntries(variables, type, bound?.id, onBind);
  if (bound) {
    return <div className="field variable-field">
      <span className="field-label-text">{label}</span>
      <Menu label={`${label}の変数`} fixedTo={belowField} entries={entries} trigger={(trigger) => <button {...trigger} type="button" className="variable-chip" title={variableValueLabel(bound)}>
        <Icon name="variable" /><span className="variable-chip-name">{bound.deleted ? "削除済み" : bound.name}</span>
      </button>} />
    </div>;
  }
  return <div className="variable-binding">
    {children}
    <Menu label={`${label}の変数`} fixedTo={belowField} entries={entries}
      trigger={(trigger) => <IconButton size="small" {...trigger} icon="variable" label={`${label}に変数を使う`} className="variable-button" />} />
  </div>;
}
