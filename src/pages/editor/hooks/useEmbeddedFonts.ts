import type { EmbeddedFont } from "@/document/types.ts";
import { Result } from "@praha/byethrow";
import { failedEmbeddedFontIds, loadEmbeddedFonts } from "@/rendering/fontLoader.ts";
import { useEffect, useState } from "react";

/**
 * 文書に埋め込んだフォントを読み込む。読み込む前は代わりの書体の寸法になるので、`loadedCount` が増えたら文字を測り直す。
 * `failedIds` は、読み込めなかったフォントファイルの ID。
 */
export function useEmbeddedFonts(fonts: EmbeddedFont[] | undefined, setError: (message: string) => void): { loadedCount: number; failedIds: string[] } {
  const [loadedCount, setLoadedCount] = useState(0);
  const [failedIds, setFailedIds] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    void loadEmbeddedFonts(fonts).then(async (result) => {
      if (!active) return;
      if (Result.isFailure(result)) setError(result.error.message);
      const failed = await failedEmbeddedFontIds(fonts);
      if (!active) return;
      setFailedIds(failed);
      setLoadedCount((count) => count + 1);
    });
    return () => { active = false; };
  }, [fonts, setError]);
  return { loadedCount, failedIds };
}
