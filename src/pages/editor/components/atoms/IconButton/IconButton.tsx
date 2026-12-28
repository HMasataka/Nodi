import type { ButtonHTMLAttributes } from "react";

import { Icon, type IconName } from "@/pages/editor/components/atoms/Icon";

type IconButtonProps = {
  icon: IconName;
  label: string;
  pressed?: boolean;
  /** small は行や見出しの中に置く 24px 角。 */
  size?: "small";
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label" | "aria-pressed">;

// 32px 角（size を small にすると 24px 角）のアイコンボタン。pressed を渡したときだけ切り換えボタンとして aria-pressed を出す。
export function IconButton({ icon, label, pressed, size, className, type = "button", ...props }: IconButtonProps) {
  return <button {...props} type={type} className={["icon-button", size && "is-small", className].filter(Boolean).join(" ")}
    aria-label={label} title={props.title ?? label} aria-pressed={pressed}>
    <Icon name={icon} />
  </button>;
}
