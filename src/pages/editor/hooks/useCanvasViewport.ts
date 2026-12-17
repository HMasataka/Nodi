import { flushSync } from "react-dom";
import { Result } from "@praha/byethrow";
import { type PointerEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";

import { absoluteGeometry } from "@/pages/editor/geometry";
import { findNode } from "@/document/commands/index.ts";
import { listenForCanvasZoom } from "@/pages/editor/canvasZoomEvents";
import { measureNode } from "@/rendering/measure.ts";
import { panScroll } from "@/pages/editor/viewport";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import type { useEditorDocument } from "@/pages/editor/hooks/useEditorDocument";
import { cameraScreenGeometry, captureCamera, documentBounds, fitCamera, focusCamera, INITIAL_CAMERA, initialCamera, zoomCamera } from "@/pages/editor/camera.ts";
import type { DragState, PanState } from "@/pages/editor/types";

const SPACE_PAN_EXCLUDED = "input, textarea, [contenteditable], button:not(.canvas-node):not(.canvas-text):not(.canvas-image)";

const UNAVAILABLE_CANVAS_CAPTURE = { view: () => null, showFrame: unavailableFocus };

function unavailableFocus() {
  return Result.fail(new Error("キャンバスを表示できません"));
}

function useSpacePressed() {
  const pressed = useRef(false);
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.code !== "Space") return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target?.closest(SPACE_PAN_EXCLUDED)) return;
      pressed.current = true;
      event.preventDefault();
    }
    function onKeyUp(event: KeyboardEvent) { if (event.code === "Space") pressed.current = false; }
    function onBlur() { pressed.current = false; }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
  return pressed;
}

export function useCanvasViewport(session: ReturnType<typeof useEditorDocument>, drag: RefObject<DragState | null>, pointDrag?: RefObject<unknown>) {
  const { designRef, focusElementRef, canvasCaptureRef, setSelectedId, documentSession } = session;
  const [camera, setCamera] = useState(INITIAL_CAMERA);
  const cameraRef = useRef(camera);
  const zoom = camera.zoom;
  const viewportRef = useRef<HTMLElement | null>(null);
  const pan = useRef<PanState | null>(null);
  const spacePressed = useSpacePressed();
  const isInteracting = useCallback(() => !!(drag.current || pointDrag?.current || pan.current), [drag, pointDrag]);

  const updateCamera = useCallback((next: typeof camera) => {
    if (![next.zoom, next.scrollLeft, next.scrollTop].every(Number.isFinite)) return;
    cameraRef.current = next;
    setCamera(next);
  }, []);

  const zoomAt = useCallback((targetZoom: number, clientX: number, clientY: number) => {
    const viewport = viewportRef.current;
    if (!viewport || isInteracting()) return;
    const rect = viewport.getBoundingClientRect();
    updateCamera(zoomCamera(cameraRef.current, targetZoom, { x: clientX - rect.left, y: clientY - rect.top }));
  }, [isInteracting, updateCamera]);

  function zoomBy(factor: number) {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const rect = viewport.getBoundingClientRect();
    zoomAt(cameraRef.current.zoom * factor, rect.left + viewport.clientWidth / 2, rect.top + viewport.clientHeight / 2);
  }

  // 画面の中心を保ったまま倍率を変える。
  function zoomTo(target: number) {
    zoomBy(target / cameraRef.current.zoom);
  }

  function fitAll() {
    const viewport = viewportRef.current;
    if (!viewport || isInteracting() || !viewport.clientWidth || !viewport.clientHeight) return;
    const bounds = documentBounds(resolveDocumentLayout(resolveDocumentInstances(designRef.current), { measure: measureNode }));
    if (bounds) updateCamera(fitCamera(bounds, { width: viewport.clientWidth, height: viewport.clientHeight }));
  }

  function focusElement(id: string) {
    const viewport = viewportRef.current;
    if (isInteracting()) return Result.fail(new Error("操作中は表示位置を変更できません"));
    const absolute = absoluteGeometry(resolveDocumentLayout(resolveDocumentInstances(designRef.current), { measure: measureNode }), id);
    if (!absolute) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    if (!viewport || viewport.clientWidth === 0 || viewport.clientHeight === 0) return unavailableFocus();

    const target = focusCamera(absolute, { width: viewport.clientWidth, height: viewport.clientHeight }, cameraRef.current.zoom);
    flushSync(() => { updateCamera(target); setSelectedId(id); });
    return Result.succeed({ absolute, ...target, screen: cameraScreenGeometry(absolute, target) });
  }

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    let initialized = false;
    const initialize = () => {
      if (initialized || !viewport.clientWidth || !viewport.clientHeight) return;
      initialized = true;
      const document = resolveDocumentLayout(resolveDocumentInstances(designRef.current), { measure: measureNode });
      updateCamera(initialCamera(document, { width: viewport.clientWidth, height: viewport.clientHeight }));
    };
    initialize();
    const observer = new ResizeObserver(initialize);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [documentSession, designRef, updateCamera]);

  // MCP の撮影のための表示。フレームを撮るときは一時的にパン・ズームし、撮り終えたら元の表示に戻す。選択は変えない。
  function showFrameForCapture(id: string) {
    const viewport = viewportRef.current;
    if (isInteracting()) return Result.fail(new Error("操作中は表示位置を変更できません"));
    const resolved = resolveDocumentLayout(resolveDocumentInstances(designRef.current), { measure: measureNode });
    const node = findNode(resolved, id);
    if (!node) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    if (node.type !== "frame") return Result.fail(new Error(`フレームではありません: ${id}`));
    const bounds = absoluteGeometry(resolved, id);
    if (!bounds) return Result.fail(new Error(`要素が見つかりません: ${id}`));
    if (!viewport || viewport.clientWidth === 0 || viewport.clientHeight === 0) return unavailableFocus();
    const previous = cameraRef.current;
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
          camera: cameraRef.current, windowWidth: window.innerWidth, devicePixelRatio: window.devicePixelRatio };
      },
      showFrame: showFrameForCapture,
    };
    return () => { canvasCaptureRef.current = UNAVAILABLE_CANVAS_CAPTURE; };
  });

  useEffect(() => {
    focusElementRef.current = focusElement;
    return () => { focusElementRef.current = unavailableFocus; };
  }, [designRef, focusElementRef, setSelectedId, zoom]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    return listenForCanvasZoom(viewport, () => cameraRef.current.zoom, zoomAt, (dx, dy) => {
      const current = cameraRef.current;
      updateCamera({ ...current, scrollLeft: current.scrollLeft + dx, scrollTop: current.scrollTop + dy });
    }, isInteracting);
  }, [zoomAt, updateCamera, isInteracting]);

  function startPan(event: PointerEvent<HTMLElement>) {
    if (isInteracting()) return;
    if (event.button !== 1 && !spacePressed.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    pan.current = {
      pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY,
      scrollLeft: cameraRef.current.scrollLeft, scrollTop: cameraRef.current.scrollTop,
    };
  }

  function continuePan(event: PointerEvent<HTMLElement>) {
    const active = pan.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const scroll = panScroll(active, event);
    updateCamera({ ...cameraRef.current, ...scroll });
  }

  function finishPan(pointerId: number) {
    if (pan.current?.pointerId === pointerId) pan.current = null;
  }

  return { camera, zoom, zoomBy, zoomTo, fitAll, viewportRef, pan, spacePressed, startPan, continuePan, finishPan };
}
