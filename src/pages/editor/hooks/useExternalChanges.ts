import { isTauri } from "@tauri-apps/api/core";
import { useEffect } from "react";

import { documentWatch } from "@/ipc/documentWatch";
import { errorMessage } from "@/document/errors.ts";

function watchFailure(error: unknown): string {
  return `ファイルの変更を監視できないため、ほかのアプリでの変更は反映されません: ${errorMessage(error)}`;
}

/** 開いているファイルが外部で変わったら `onChange` を呼ぶ。`onChange` と `setError` には、描き直しても変わらない関数を渡す。 */
export function useExternalChanges(filePath: string | null, onChange: () => void, setError: (message: string) => void) {
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let active = true;
    documentWatch.onChange(() => { onChange(); })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      })
      .catch((error: unknown) => { if (active) setError(watchFailure(error)); });
    return () => { active = false; unlisten?.(); };
  }, [onChange, setError]);

  useEffect(() => {
    if (!isTauri() || !filePath) return;
    let active = true;
    documentWatch.start(filePath).catch((error: unknown) => { if (active) setError(watchFailure(error)); });
    return () => {
      active = false;
      documentWatch.stop().catch(() => {
        // 止められなくても困らない。次の監視を始めるときに前の監視は止まり、通知が届いても今のファイルの内容と比べてから扱う。
      });
    };
  }, [filePath, setError]);
}
