import { IconButton } from "@/pages/editor/components/atoms/IconButton";

export type SectionHeaderAction = {
  // add は一つだけ持てる節の未設定と複数持てる節、remove は設定済みの節に使う。
  kind: "add" | "remove";
  label: string;
  onClick(): void;
  disabled?: boolean;
};

type SectionHeaderProps = {
  title: string;
  // 省略すると、常にある節として記号を出さない。
  action?: SectionHeaderAction | readonly SectionHeaderAction[];
  /** 上書きの状態で、節の並びを丸ごと上書きしているときに置く戻す。＋・−の左に出す。 */
  reset?: { label: string; onClick(): void };
  id?: string;
};

// プロパティやアセットの節の見出し。右端に＋か−の操作を置く。
export function SectionHeader({ title, action, reset, id }: SectionHeaderProps) {
  return <div className="section-header">
    <h3 id={id} className="section-header-title">{title}</h3>
    {reset ? <IconButton size="small" icon="reset" label={reset.label} className="section-header-action" onClick={reset.onClick} /> : null}
    {[action ?? []].flat().map(({ kind, label, disabled, onClick }) => <IconButton key={kind} size="small" icon={kind === "add" ? "plus" : "minus"} label={label} className="section-header-action"
      disabled={disabled} onClick={onClick} />)}
  </div>;
}
