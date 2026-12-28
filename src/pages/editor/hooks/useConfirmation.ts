import { useState } from "react";

import type { ConfirmationRequest } from "@/pages/editor/confirmation.ts";
import { createStore, useStore } from "@/pages/editor/store.ts";

type Confirmation = ConfirmationRequest & { resolve(answer: boolean): void };

/** 確認のダイアログ。`confirm` で開き、選んだ操作を待つ。 */
export function useConfirmation() {
  const [store] = useState(() => createStore<Confirmation | null>(null));

  // ダイアログを開いている間に重ねて開いたときは取り消し扱いにする。
  function confirm(request: ConfirmationRequest): Promise<boolean> {
    if (store.get()) return Promise.resolve(false);
    return new Promise((resolve) => store.set({ ...request, resolve: (answer) => {
      store.set(null);
      resolve(answer);
    } }));
  }

  return { confirmation: useStore(store), confirm };
}
