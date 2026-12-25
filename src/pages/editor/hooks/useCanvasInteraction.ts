import { Result } from "@praha/byethrow";
import { type PointerEvent, useEffect, useRef, useState } from "react";

import { cameraWorldPoint } from "@/pages/editor/camera.ts";
import { measureNode } from "@/rendering/measure.ts";
import { movePathPoint } from "@/document/pathEdit.ts";
import type { PathPointPart } from "@/document/pathEdit.ts";
import { resolveDocumentInstances } from "@/document/instances.ts";
import { resolveDocumentLayout } from "@/document/layout.ts";
import { screenDeltaToDocument } from "@/pages/editor/viewport";
import { toggleSelection } from "@/pages/editor/selection";
import { useCanvasViewport } from "@/pages/editor/hooks/useCanvasViewport";
import type { useEditorDocument } from "@/pages/editor/hooks/useEditorDocument";
import { absoluteGeometry, listLocatedNodes } from "@/document/geometry.ts";
import type { Document, DocumentNode, PathNode } from "@/document/types";
import type { DragState, DrawingState, DrawTool, PenState, SelectionRegion } from "@/pages/editor/types";
import { drawingGeometry, frameTransform, MIN_MARQUEE_SIZE, nodesInBounds, type ResizeCorner, resizeFromWorldDelta } from "@/pages/editor/geometry";
import { extendPen, finishPenInput, penLocalPoint } from "@/pages/editor/pen.ts";
import { fillSlot, findNode, moveNode, moveNodes, setNodeGeometry, setPath } from "@/document/commands/index.ts";
import { IDENTITY_TRANSFORM, invertTransform, transformPoint, transformVector } from "@/document/transform.ts";
import { type SlotArea, slotAreas, slotDropTarget } from "@/pages/editor/slots.ts";
import { type SnapGuide, snapMove, snapResize } from "@/pages/editor/snapping";

import { drawnElementInput } from "@/pages/editor/creation";
import { isTextEditingTarget } from "@/pages/editor/shortcuts.ts";

export function useCanvasInteraction(session: ReturnType<typeof useEditorDocument>) {
  const {
    designRef, selectedIds, setSelectedId, setSelectedIds, setError, agentApi, isDialogOpen,
    beginPreview, previewDocument, finishPreview, stepHistory: stepDocumentHistory,
  } = session;
  const drag = useRef<DragState | null>(null);
  const pathDrag = useRef<{ original: Document; node: PathNode; index: number; part: PathPointPart; pointerId: number } | null>(null);
  const { camera, zoom, zoomBy, zoomTo, fitAll, viewportRef, pan, spacePressed, startPan, continuePan, finishPan } = useCanvasViewport(session, drag, pathDrag);
  const [drawTool, setDrawToolState] = useState<DrawTool>("select");
  // 要素を slot の範囲へドラッグしているときの、入る先の slot。
  const [slotDrop, setSlotDrop] = useState<SlotArea | null>(null);
  const slotDrag = useRef<{ areas: SlotArea[]; target: SlotArea | null; dx: number; dy: number } | null>(null);
  const [pen, setPen] = useState<PenState | null>(null);
  const penRef = useRef<PenState | null>(null);
  const [drawing, setDrawing] = useState<DrawingState | null>(null);
  const drawingRef = useRef<DrawingState | null>(null);
  const [selection, setSelection] = useState<SelectionRegion | null>(null);
  const selectionRef = useRef<SelectionRegion | null>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [selectedPathPoint, setSelectedPathPoint] = useState<{ nodeId: string; index: number } | null>(null);

  function worldPoint(event: PointerEvent<Element>) {
    const viewport = viewportRef.current!;
    const rect = viewport.getBoundingClientRect();
    return cameraWorldPoint(camera, { x: event.clientX - rect.left, y: event.clientY - rect.top });
  }

  function cancelPen() {
    penRef.current = null;
    setPen(null);
  }

  function setDrawTool(tool: DrawTool) {
    cancelPathPointDrag();
    if (tool !== "path") cancelPen();
    if (tool !== "rectangle" && tool !== "ellipse") cancelDrawing();
    setDrawToolState(tool);
  }

  function startPathPointDrag(event: PointerEvent<SVGElement>, node: PathNode, index: number, part: PathPointPart) {
    if (event.button !== 0 || drag.current || pathDrag.current || spacePressed.current || drawTool !== "select") return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    beginPreview();
    pathDrag.current = { original: designRef.current, node, index, part, pointerId: event.pointerId };
    if (part === "anchor") setSelectedPathPoint({ nodeId: node.id, index });
  }

  function continuePathPointDrag(event: PointerEvent<SVGElement>) {
    const active = pathDrag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const world = worldPoint(event);
    const located = listLocatedNodes(active.original).find(({ node }) => node.id === active.node.id);
    if (!located) return;
    const local = transformPoint(invertTransform(located.world), world);
    const commands = movePathPoint(active.node.commands, active.index, active.part,
      { x: local.x / active.node.width, y: local.y / active.node.height });
    if (!commands) return;
    const result = setPath(active.original, active.node.id, { commands });
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    previewDocument(result.value);
  }

  function finishPathPointDrag(pointerId: number) {
    const active = pathDrag.current;
    if (!active || active.pointerId !== pointerId) return;
    pathDrag.current = null;
    const final = findNode(designRef.current, active.node.id);
    finishPreview(final?.type === "path" && JSON.stringify(final.commands) !== JSON.stringify(active.node.commands));
  }

  function cancelPathPointDrag() {
    if (!pathDrag.current) return;
    pathDrag.current = null;
    finishPreview(false);
  }

  function finishPen(closed: boolean) {
    const active = penRef.current;
    if (!active) return;
    const input = finishPenInput(active, closed);
    if (!input) return;
    const result = agentApi.add(input);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    cancelPen();
    setSelectedId(result.value.id);
    setDrawTool("select");
  }

  function penPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || spacePressed.current || pan.current) return;
    event.preventDefault();
    event.stopPropagation();
    const world = worldPoint(event);
    const active = penRef.current;
    if (active) {
      const point = penLocalPoint(world, active.parentTransform);
      const result = extendPen(active, point, zoom);
      if (result.kind === "close") finishPen(true);
      else if (result.kind === "limit") setError("ペンで追加できる点は2047個までです");
      else if (result.kind === "append") { penRef.current = result.draft; setPen(result.draft); }
      return;
    }
    const frameId = event.target instanceof Element ? event.target.closest("[data-frame-id]")?.getAttribute("data-frame-id") ?? null : null;
    const parentTransform = frameId ? frameTransform(designRef.current, frameId) : IDENTITY_TRANSFORM;
    if (!parentTransform) return;
    const point = penLocalPoint(world, parentTransform);
    const next = { parentId: frameId, parentTransform, points: [point], cursor: point };
    penRef.current = next;
    setPen(next);
  }

  function updatePenCursor(event: PointerEvent<HTMLDivElement>) {
    const active = penRef.current;
    if (!active) return;
    const world = worldPoint(event);
    const next = { ...active, cursor: penLocalPoint(world, active.parentTransform) };
    penRef.current = next;
    setPen(next);
  }

  function startDrag(event: PointerEvent<HTMLElement>, node: DocumentNode) {
    if (event.button !== 0 || drag.current || spacePressed.current || drawTool !== "select") return;
    event.stopPropagation();
    if (event.shiftKey) {
      setSelectedIds((ids) => toggleSelection(ids, node.id));
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    beginPreview();
    if (selectedIds.length > 1 && selectedIds.includes(node.id)) {
      drag.current = { mode: "group", ids: selectedIds, original: designRef.current, pointerId: event.pointerId,
        clientX: event.clientX, clientY: event.clientY, zoom };
      return;
    }
    // 要素を slot の範囲へドラッグして入れられるよう、ドラッグを始めたときの slot の範囲を求めておく。
    slotDrag.current = { areas: slotAreas(designRef.current, resolveDocumentLayout(resolveDocumentInstances(designRef.current), { measure: measureNode })), target: null, dx: 0, dy: 0 };
    drag.current = {
      mode: "move", id: node.id, pointerId: event.pointerId,
      original: designRef.current,
      clientX: event.clientX, clientY: event.clientY,
      x: node.x, y: node.y, width: node.width, height: node.height, rotation: node.rotation,
      parentTransform: listLocatedNodes(designRef.current).find(({ node: item }) => item.id === node.id)?.parent ?? IDENTITY_TRANSFORM, zoom,
    };
    setSelectedId(node.id);
  }

  function startResize(event: PointerEvent<HTMLSpanElement>, node: DocumentNode, corner: ResizeCorner = { x: 1, y: 1 }) {
    if (event.button !== 0 || drag.current || spacePressed.current || drawTool !== "select") return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.parentElement?.setPointerCapture(event.pointerId);
    beginPreview();
    drag.current = {
      mode: "resize", corner, id: node.id, pointerId: event.pointerId,
      original: designRef.current,
      clientX: event.clientX, clientY: event.clientY,
      x: node.x, y: node.y, width: node.width, height: node.height, rotation: node.rotation,
      parentTransform: listLocatedNodes(designRef.current).find(({ node: item }) => item.id === node.id)?.parent ?? IDENTITY_TRANSFORM, zoom,
    };
    setSelectedId(node.id);
  }

  function continueDrag(event: PointerEvent<HTMLElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = screenDeltaToDocument(event.clientX - active.clientX, active.zoom);
    const dy = screenDeltaToDocument(event.clientY - active.clientY, active.zoom);
    if (active.mode === "group") {
      const snapped = snapMove(active.original, active.ids, dx, dy, active.zoom);
      setGuides(snapped.guides);
      const moved = moveNodes(active.original, active.ids, snapped.dx, snapped.dy);
      if (Result.isFailure(moved)) { setError(moved.error.message); return; }
      if (moved.value !== designRef.current) previewDocument(moved.value);
      return;
    }
    if (active.mode === "move" && slotDrag.current) {
      const target = slotDropTarget(active.original, slotDrag.current.areas, worldPoint(event), active.id) ?? null;
      slotDrag.current = { ...slotDrag.current, target, dx, dy };
      setSlotDrop(target);
    }
    const proposed = active.mode === "resize"
      ? resizeFromWorldDelta(active, active.parentTransform, { x: dx, y: dy }, active.corner)
      : { x: active.x, y: active.y, width: active.width, height: active.height };
    // スナップは右下のつまみの位置で合わせるため、ほかのつまみではスナップしない。
    const snapped = active.mode === "resize"
      ? active.corner && (!active.corner.x || !active.corner.y) ? { geometry: proposed, guides: [] as SnapGuide[] } : snapResize(active.original, active.id, proposed, active.zoom)
      : (() => {
        const result = snapMove(active.original, [active.id], dx, dy, active.zoom);
        const local = transformVector(invertTransform(active.parentTransform), { x: result.dx, y: result.dy });
        return { geometry: { x: active.x + local.x, y: active.y + local.y, width: active.width, height: active.height }, guides: result.guides };
      })();
    setGuides(snapped.guides);
    const geometry = snapped.geometry;
    const current = findNode(designRef.current, active.id);
    if (current && current.x === geometry.x && current.y === geometry.y && current.width === geometry.width && current.height === geometry.height) return;
    // つまみを掴んだときの大きさ（内容に合わせた解決後の値）を基準に、変えた向きだけを反映する。
    const moved = setNodeGeometry(active.original, active.id, geometry, { x: active.x, y: active.y, width: active.width, height: active.height });
    if (Result.isFailure(moved)) { setError(moved.error.message); return; }
    previewDocument(moved.value);
  }

  function finishDrag(pointerId: number) {
    const active = drag.current;
    if (!active || active.pointerId !== pointerId) return;
    drag.current = null;
    setGuides([]);
    if (active.mode === "group") { finishPreview(designRef.current !== active.original); return; }
    const dropped = active.mode === "move" ? slotDrag.current?.target : null;
    const moved = slotDrag.current;
    slotDrag.current = null;
    setSlotDrop(null);
    if (dropped && moved) {
      // slot に入れるときは、要素を元の場所から移し、落とした位置が slot の中で同じ見た目の位置になるよう座標を直す。
      const start = absoluteGeometry(active.original, active.id);
      const filled = fillSlot(active.original, dropped.instanceId, dropped.key, [active.id]);
      const placed = Result.isFailure(filled) || !start ? filled
        : moveNode(filled.value, active.id, Math.round(start.x + moved.dx - dropped.bounds.x), Math.round(start.y + moved.dy - dropped.bounds.y));
      if (Result.isFailure(placed)) { setError(placed.error.message); finishPreview(designRef.current !== active.original); return; }
      previewDocument(placed.value);
      finishPreview(true);
      return;
    }
    // 掴んだときの大きさは解決後の値で格納値と違うことがあるため、文書が変わったかで判断する。
    finishPreview(designRef.current !== active.original);
  }

  function stepHistory(direction: "undo" | "redo") {
    if (!drag.current && !pathDrag.current && !penRef.current) stepDocumentHistory(direction);
  }

  function beginDrawing(event: PointerEvent<HTMLDivElement>) {
    if (drawTool === "select" || drawTool === "path" || event.button !== 0 || spacePressed.current || pan.current || drawingRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    // メモはフレームの上でも最上位に置く。
    const frameId = drawTool === "note" || !(event.target instanceof Element) ? null : event.target.closest("[data-frame-id]")?.getAttribute("data-frame-id") ?? null;
    const parentTransform = frameId ? frameTransform(designRef.current, frameId) : IDENTITY_TRANSFORM;
    if (!parentTransform) return;
    const start = worldPoint(event);
    const next = { pointerId: event.pointerId, tool: drawTool, start, end: start, parentId: frameId, parentTransform };
    drawingRef.current = next;
    setDrawing(next);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function updateDrawing(event: PointerEvent<HTMLDivElement>) {
    const active = drawingRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const next = { ...active, end: worldPoint(event) };
    drawingRef.current = next;
    setDrawing(next);
  }

  function cancelDrawing(pointerId?: number) {
    if (!drawingRef.current || (pointerId !== undefined && drawingRef.current.pointerId !== pointerId)) return;
    drawingRef.current = null;
    setDrawing(null);
  }

  function updateSelection(event: PointerEvent<HTMLDivElement>) {
    const active = selectionRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const next = { ...active, end: worldPoint(event) };
    selectionRef.current = next;
    setSelection(next);
  }

  function finishSelection(event: PointerEvent<HTMLDivElement>) {
    const active = selectionRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    selectionRef.current = null;
    setSelection(null);
    const end = worldPoint(event);
    const bounds = drawingGeometry(active.start, end);
    if (bounds.width < MIN_MARQUEE_SIZE || bounds.height < MIN_MARQUEE_SIZE) {
      if (!active.additive) setSelectedIds([]);
      return;
    }
    const ids = nodesInBounds(designRef.current, bounds);
    setSelectedIds((current) => active.additive ? [...new Set([...current, ...ids])] : ids);
  }

  function cancelSelection(pointerId?: number) {
    if (!selectionRef.current || (pointerId !== undefined && selectionRef.current.pointerId !== pointerId)) return;
    selectionRef.current = null;
    setSelection(null);
  }

  function finishDrawing(event: PointerEvent<HTMLDivElement>) {
    const active = drawingRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const end = worldPoint(event);
    const geometry = drawingGeometry(active.start, end, active.parentTransform);
    cancelDrawing(event.pointerId);
    const input = drawnElementInput(active.tool, geometry, active.parentId ?? undefined);
    if (!input) return;
    const result = agentApi.add(input);
    if (Result.isFailure(result)) { setError(result.error.message); return; }
    setSelectedId(result.value.id);
    setDrawTool("select");
    // メモは置いたらそのまま本文を入力できるよう、プロパティの本文の欄へ移る。
    if (input.type === "note") requestAnimationFrame(() => (window.document.querySelector("textarea[aria-label='メモの本文']") as HTMLTextAreaElement | null)?.focus());
  }

  function onWorldPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (drawTool === "path") penPointerDown(event);
    else if (drawTool !== "select") beginDrawing(event);
    else if (event.target === event.currentTarget && !spacePressed.current && event.button === 0) {
      const start = worldPoint(event);
      const next = { pointerId: event.pointerId, start, end: start, additive: event.shiftKey };
      selectionRef.current = next;
      setSelection(next);
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isDialogOpen) return;
      if (event.key === "Escape" && pathDrag.current) { cancelPathPointDrag(); event.preventDefault(); return; }
      if (event.key === "Escape" && drawingRef.current) {
        cancelDrawing();
        setDrawTool("select");
        event.preventDefault();
        return;
      }
      if (event.key === "Escape" && penRef.current) { cancelPen(); setDrawTool("select"); event.preventDefault(); return; }
      if (event.key === "Escape" && selectionRef.current) { cancelSelection(); event.preventDefault(); return; }
      if (event.key === "Enter" && penRef.current && !isTextEditingTarget(event.target)) { finishPen(false); event.preventDefault(); }
    }
    // ショートカット（window で受ける）より先に、描画中の Esc や Enter を処理する。
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  });

  return {
    drag, pathDrag, camera, zoom, zoomBy, zoomTo, fitAll, viewportRef, drawTool, setDrawTool, drawing, pen, selection, guides, selectedPathPoint, slotDrop,
    startDrag, startResize, continueDrag, finishDrag, stepHistory,
    startPan, continuePan, finishPan,
    onWorldPointerDown, updateDrawing, finishDrawing, cancelDrawing, updatePenCursor, finishPen,
    startPathPointDrag, continuePathPointDrag, finishPathPointDrag, cancelPathPointDrag,
    updateSelection, finishSelection, cancelSelection,
  };
}
