import { hasIcon } from "@/document/iconLibrary.ts";
import { pushRecentIcon } from "@/pages/editor/components/molecules/IconPicker";
import { useState } from "react";
import { createStore, useStore } from "@/pages/editor/store.ts";

const RECENT_ICONS_KEY = "nodi.recentIcons";

function readRecentIcons(): string[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(RECENT_ICONS_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter((name) => typeof name === "string" && hasIcon("lucide", name)) : [];
  } catch { return []; }
}

/** 最近使ったアイコン。見る人ごとの便利な記録なので、ブラウザに残す（読めなければ空から始める）。 */
export function useRecentIcons(): { recentIcons: string[]; rememberIcon(name: string): void } {
  const [store] = useState(() => createStore(readRecentIcons()));
  function rememberIcon(name: string) {
    store.set(pushRecentIcon(store.get(), name));
    try { window.localStorage.setItem(RECENT_ICONS_KEY, JSON.stringify(store.get())); } catch { /* 残せなくても使える */ }
  }
  return { recentIcons: useStore(store), rememberIcon };
}
