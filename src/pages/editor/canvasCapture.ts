import { Result } from "@praha/byethrow";

import type { Geometry } from "@/document/types.ts";
import { cameraWorldPoint, type CanvasCamera } from "@/pages/editor/camera.ts";

/**
 * MCP へ返す画像の長辺の上限（px）。Claude が通常の解像度で読む長辺の上限に合わせる。
 * tool_result の画像は自動で縮小されず、大きすぎるとエラーになる（https://platform.claude.com/docs/en/build-with-claude/vision）。
 */
export const MAX_CAPTURE_EDGE = 1568;

/** 撮影するキャンバスの表示。`viewport` は WebView の左上を原点にした CSS px の範囲。 */
export interface CanvasView {
  element: HTMLElement;
  viewport: Geometry;
  camera: CanvasCamera;
  /** WebView の幅（CSS px）。撮った画像の幅との比から、画像の画素と CSS px の比を求める。 */
  windowWidth: number;
  devicePixelRatio: number;
}

export interface CaptureLayout {
  /** WebView 全体の画像から切り出す範囲（画像の画素）。 */
  source: Geometry;
  /** 返す画像の大きさ（画素）。 */
  width: number;
  height: number;
  /** 画像に写る文書の範囲（文書の座標）。 */
  region: Geometry;
  /** 長辺の上限に収めるために掛けた倍率。縮小しなければ 1。 */
  downscale: number;
}

export function captureLayout(view: Pick<CanvasView, "viewport" | "camera" | "windowWidth">, image: { width: number; height: number }, maxEdge = MAX_CAPTURE_EDGE): CaptureLayout {
  const ratio = image.width / view.windowWidth;
  const left = Math.max(0, Math.round(view.viewport.x * ratio));
  const top = Math.max(0, Math.round(view.viewport.y * ratio));
  const right = Math.min(image.width, Math.round((view.viewport.x + view.viewport.width) * ratio));
  const bottom = Math.min(image.height, Math.round((view.viewport.y + view.viewport.height) * ratio));
  const source = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  const downscale = Math.min(1, maxEdge / Math.max(source.width, source.height, 1));
  const origin = cameraWorldPoint(view.camera, { x: left / ratio - view.viewport.x, y: top / ratio - view.viewport.y });
  return {
    source,
    width: Math.round(source.width * downscale),
    height: Math.round(source.height * downscale),
    region: { x: origin.x, y: origin.y, width: source.width / ratio / view.camera.zoom, height: source.height / ratio / view.camera.zoom },
    downscale,
  };
}

export interface DecodedSnapshot {
  width: number;
  height: number;
  /** 範囲を切り出して大きさを変え、PNG の base64 にする。 */
  crop(layout: CaptureLayout): Promise<Result.Result<string, Error>>;
}

export interface CaptureEnvironment {
  /** WebView 全体を OS の撮影機能で PNG にする。 */
  snapshot(): Promise<ArrayBuffer>;
  decode(png: ArrayBuffer): Promise<DecodedSnapshot>;
  /** 選択枠やガイドを隠す。戻り値で元に戻す。 */
  hideOverlays(element: HTMLElement): () => void;
  /** フォント・画像の読み込みと、隠した表示の描画が終わるまで待つ。 */
  settle(element: HTMLElement): Promise<void>;
}

export interface CanvasCapture {
  image: { mimeType: "image/png"; data: string };
  revisionId: string;
  region: Geometry;
  zoom: number;
  devicePixelRatio: number;
  width: number;
  height: number;
  /** 文書の 1px が画像の何画素になるか。 */
  scale: number;
  downscale: number;
}

export interface CanvasCaptureSource {
  view(): CanvasView | null;
  revisionId(): string;
}

export function createCanvasCapture(source: CanvasCaptureSource, environment: CaptureEnvironment) {
  let capturing = false;
  return async function captureCanvas(): Promise<Result.Result<CanvasCapture, Error>> {
    if (capturing) return Result.fail(new Error("前の撮影が終わっていません"));
    const before = source.view();
    if (!before) return Result.fail(new Error("キャンバスを表示できません"));
    capturing = true;
    const restore = environment.hideOverlays(before.element);
    try {
      await environment.settle(before.element);
      // 待っているあいだに表示が動いていても、撮る直前の表示で数値を返す。
      const view = source.view();
      if (!view) return Result.fail(new Error("キャンバスを表示できません"));
      const revisionId = source.revisionId();
      const decoded = await environment.decode(await environment.snapshot());
      const layout = captureLayout(view, decoded);
      if (layout.width === 0 || layout.height === 0) return Result.fail(new Error("キャンバスが画面に表示されていません"));
      const data = await decoded.crop(layout);
      if (Result.isFailure(data)) return data;
      return Result.succeed({
        image: { mimeType: "image/png", data: data.value }, revisionId, region: layout.region, zoom: view.camera.zoom,
        devicePixelRatio: view.devicePixelRatio, width: layout.width, height: layout.height,
        scale: layout.width / layout.region.width, downscale: layout.downscale,
      });
    } catch (error) {
      return Result.fail(error instanceof Error ? error : new Error(String(error)));
    } finally {
      restore();
      capturing = false;
    }
  };
}

function nextFrame() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

export function browserCaptureEnvironment(snapshot: () => Promise<ArrayBuffer>): CaptureEnvironment {
  return {
    snapshot,
    async decode(png) {
      const bitmap = await createImageBitmap(new Blob([png], { type: "image/png" }));
      return {
        width: bitmap.width,
        height: bitmap.height,
        async crop(layout) {
          const canvas = document.createElement("canvas");
          canvas.width = layout.width;
          canvas.height = layout.height;
          const context = canvas.getContext("2d");
          if (!context) return Result.fail(new Error("画像を切り出せません"));
          context.imageSmoothingQuality = "high";
          context.drawImage(bitmap, layout.source.x, layout.source.y, layout.source.width, layout.source.height, 0, 0, layout.width, layout.height);
          bitmap.close();
          return Result.succeed(canvas.toDataURL("image/png").slice("data:image/png;base64,".length));
        },
      };
    },
    hideOverlays(element) {
      element.dataset.capturing = "";
      return () => { delete element.dataset.capturing; };
    },
    async settle(element) {
      await document.fonts.ready;
      // 読み込めない画像は、編集画面でも読み込めないまま表示している。撮影は失敗にせず、その表示を撮る。
      await Promise.allSettled(Array.from(element.querySelectorAll("img"), (image) => image.decode()));
      // 隠した表示を描き終えてから撮るため、2 フレーム待つ。
      await nextFrame();
      await nextFrame();
    },
  };
}
