import { fontFilesOf } from "@/pages/editor/components/organisms/AssetsPanel";
import { type RefObject, useEffect, useRef } from "react";

/** ttf・otf のファイルをキャンバスへドロップしたら `onDrop` に渡す。 */
export function useFontFileDrop(viewportRef: RefObject<HTMLElement | null>, onDrop: (files: File[]) => void) {
  const latest = useRef(onDrop);
  latest.current = onDrop;
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const onDragOver = (event: DragEvent) => { if (event.dataTransfer?.types.includes("Files")) event.preventDefault(); };
    const onDropFiles = (event: DragEvent) => {
      const files = event.dataTransfer ? fontFilesOf(event.dataTransfer.files) : [];
      if (files.length === 0) return;
      event.preventDefault();
      latest.current(files);
    };
    viewport.addEventListener("dragover", onDragOver);
    viewport.addEventListener("drop", onDropFiles);
    return () => { viewport.removeEventListener("dragover", onDragOver); viewport.removeEventListener("drop", onDropFiles); };
  }, [viewportRef]);
}
