import { flushSync } from "react-dom";
import { Result } from "@praha/byethrow";
import { type PointerEvent, useCallback, useEffect, useRef, useState } from "react";

import { absoluteGeometry } from "@/pages/editor/geometry";
import type { CanvasContext } from "@/pages/editor/interactions/context.ts";
import type { CanvasOperation } from "@/pages/editor/types";
import type { EditorSession } from "@/pages/editor/hooks/useEditorDocument";
import { findNode } from "@/document/commands/index.ts";
import { listenForCanvasZoom } from "@/pages/editor/canvasZoomEvents";
import { panScroll } from "@/pages/editor/viewport";
import { resolveForScreen } from "@/rendering/resolveForScreen.ts";
import { cameraScreenGeometry, captureCamera, documentBounds, fitCamera, focusCamera, INITIAL_CAMERA, initialCamera, zoomCamera } from "@/pages/editor/camera.ts";
import { createStore, type Store, useStore } from "@/pages/editor/store.ts";
import { locksCamera, penDraft } from "@/pages/editor/canvasOperation.ts";

const UNAVAILABLE_CANVAS_CAPTURE = { view: () => null, showFrame: unavailableFocus };

function unavailableFocus() {
  return Result.fail(new Error("キャンバスを表示できません"));
}

export function useCanvasViewport(session: EditorSession, active: Store<CanvasOperation | null>, canStart: CanvasContext["canStart"]) {
  const { state: { documentSessionId }, editor, canvas: { focusElementRef, canvasCaptureRef } } = session;
  const [cameraStore] = useState(() => createStore(INITIAL_CAMERA));
  const camera = useStore(cameraStore);
  const zoom = camera.zoom;
  const viewportRef = useRef<HTMLElement | null>(null);
  const isCameraLocked = useCallback(() => locksCamera(active.get()), [active]);

  const updateCamera = useCallback((next: typeof camera) => {
    if (![next.zoom, next.scrollLeft, next.scrollTop].every(Number.isFinite)) return;
    cameraStore.set(next);
  }, [cameraStore]);

  const zoomAt = useCallback((targetZoom: number, clientX: number, clientY: number) => {
    const viewport = viewportRef.current;
    if (!viewport || isCameraLocked()) return;
    const rect = viewport.getBoundingClientRect();
    updateCamera(zoomCamera(cameraStore.get(), targetZoom, { x: clientX - rect.left, y: clientY - rect.top }));
  }, [cameraStore, isCameraLocked, updateCamera]);

  function zoomBy(factor: number) {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    zoomAt(cameraStore.get().zoom * factor, rect.left + viewport.clientWidth / 2, rect.top + viewport.clientHeight / 2);
  }

  // 画面の中心を保ったまま倍率を変える。
  function zoomTo(target: number) {
    zoomBy(target / cameraStore.get().zoom);
  }

  function fitAll() {
    const viewport = viewportRef.current;
    if (!viewport || isCameraLocked() || !viewport.clientWidth || !viewport.clientHeight) return;
    const bounds = documentBounds(resolveForScreen(editor.design()));
    if (bounds) updateCamera(fitCamera(bounds, { width: viewport.clientWidth, height: viewport.clientHeight }));
  }

  function focusElement(id: string) {
    const viewport = viewportRef.current;
    if (isCameraLocked()) return Result.fail(new Error("操作中は表示位置を変更できません"));
    const absolute = absoluteGeometry(resolveForScreen(editor.design()), id);
    if (!absolute) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    if (!viewport || viewport.clientWidth === 0 || viewport.clientHeight === 0) return unavailableFocus();

    const target = focusCamera(absolute, { width: viewport.clientWidth, height: viewport.clientHeight }, cameraStore.get().zoom);
    flushSync(() => { updateCamera(target); editor.setSelectedId(id); });
    return Result.succeed({ absolute, ...target, screen: cameraScreenGeometry(absolute, target) });
  }

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let initialized = false;
    const initialize = () => {
      if (initialized || !viewport.clientWidth || !viewport.clientHeight) return;
      initialized = true;
      const document = resolveForScreen(editor.design());
      updateCamera(initialCamera(document, { width: viewport.clientWidth, height: viewport.clientHeight }));
    };
    initialize();
    const observer = new ResizeObserver(initialize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [documentSessionId, editor, updateCamera]);

  // MCP の撮影のための表示。フレームを撮るときは一時的にパン・ズームし、撮り終えたら元の表示に戻す。選択は変えない。
  function showFrameForCapture(id: string) {
    const viewport = viewportRef.current;
    if (isCameraLocked()) return Result.fail(new Error("操作中は表示位置を変更できません"));
    const resolved = resolveForScreen(editor.design());
    const node = findNode(resolved, id);
    if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    if (node.type !== "frame") return Result.fail(new Error(`フレームではありません: ${id}`));
    const bounds = absoluteGeometry(resolved, id);
    if (!bounds) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    if (!viewport || viewport.clientWidth === 0 || viewport.clientHeight === 0) return unavailableFocus();
    const previous = cameraStore.get();
    flushSync(() => updateCamera(captureCamera(bounds, { width: viewport.clientWidth, height: viewport.clientHeight })));
    return Result.succeed({ bounds, restore: () => flushSync(() => updateCamera(previous)) });
  }

  useEffect(() => {
    canvasCaptureRef.current = {
      view() {
        const element = viewportRef.current;
        if (!element || element.clientWidth === 0 || element.clientHeight === 0) return null;
        const rect = element.getBoundingClientRect();
        return { element, viewport: { x: rect.left + element.clientLeft, y: rect.top + element.clientTop, width: element.clientWidth, height: element.clientHeight },
          camera: cameraStore.get(), windowWidth: window.innerWidth, devicePixelRatio: window.devicePixelRatio };
      },
      showFrame: showFrameForCapture,
    };
    return () => { canvasCaptureRef.current = UNAVAILABLE_CANVAS_CAPTURE; };
  });

  useEffect(() => {
    focusElementRef.current = focusElement;
    return () => { focusElementRef.current = unavailableFocus; };
  }, [editor, focusElementRef, zoom]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    return listenForCanvasZoom(viewport, () => cameraStore.get().zoom, zoomAt, (dx, dy) => {
      const current = cameraStore.get();
      updateCamera({ ...current, scrollLeft: current.scrollLeft + dx, scrollTop: current.scrollTop + dy });
    }, isCameraLocked);
  }, [cameraStore, zoomAt, updateCamera, isCameraLocked]);

  function startPan(event: PointerEvent<HTMLElement>) {
    if (!canStart("pan", event)) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const { scrollLeft, scrollTop } = cameraStore.get();
    active.set({ kind: "pan", pan: { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, scrollLeft, scrollTop }, pen: penDraft(active.get()) });
  }

  function continuePan(event: PointerEvent<HTMLElement>) {
    const operation = active.get();
    if (operation?.kind !== "pan" || operation.pan.pointerId !== event.pointerId) return;
    updateCamera({ ...cameraStore.get(), ...panScroll(operation.pan, event) });
  }

  function finishPan(pointerId: number) {
    const operation = active.get();
    if (operation?.kind !== "pan" || operation.pan.pointerId !== pointerId) return;
    active.set(operation.pen && { kind: "pen", pen: operation.pen });
  }

  return { camera, zoom, zoomBy, zoomTo, fitAll, viewportRef, startPan, continuePan, finishPan };
}
