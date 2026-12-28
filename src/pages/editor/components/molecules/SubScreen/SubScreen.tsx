import type { ReactNode } from "react";

import { Icon } from "@/pages/editor/components/atoms/Icon";

// プロパティの見出しの下を置き換えて開く下位の画面。見出しの左で戻り、右端に `action` を置く。
export function SubScreen({ title, onBack, action, children }: { title: string; onBack(): void; action?: ReactNode; children: ReactNode }) {
  return <div className="sub-screen">
    <div className="sub-screen-heading">
      <button type="button" className="sub-screen-back" onClick={onBack}><Icon name="chevronLeft" /><span>{title}</span></button>
      {action}
    </div>
    {children}
  </div>;
}
