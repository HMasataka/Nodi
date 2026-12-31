import type { Document } from "@/document/types.ts";
import { errorMessage } from "@/document/errors.ts";
import { paintNode } from "@/export/paintNode.ts";
import { Result } from "@praha/byethrow";
import { browserEnvironment, type RenderEnvironment } from "@/export/renderEnvironment.ts";
import { type FrameMoment, resolveExportedFrame } from "@/export/exportedFrame.ts";

async function paintFrame(document: Document, frameId: string, environment: RenderEnvironment, moment: FrameMoment): Promise<Result.Result<HTMLCanvasElement, Error>> {
  const canvas = environment.createCanvas();
  const ctx = canvas.getContext("2d");
  if (!ctx) return Result.fail(new Error("PNG の描画領域を作成できません"));
  const exported = await resolveExportedFrame(document, frameId, ctx, environment, moment);
  if (Result.isFailure(exported)) return exported;
  const { frame, notes, resolve } = exported.value;
  canvas.width = Math.round(frame.width);
  canvas.height = Math.round(frame.height);
  ctx.beginPath();
  ctx.rect(0, 0, canvas.width, canvas.height);
  ctx.clip();
  for (const node of [frame, ...notes]) {
    const painted = await paintNode(ctx, node, environment, resolve);
    if (Result.isFailure(painted)) return painted;
  }
  return Result.succeed(canvas);
}

/** 文書の中のフレームを PNG に描く。 */
export async function renderFramePng(document: Document, frameId: string, environment: RenderEnvironment = browserEnvironment, moment: FrameMoment = {}): Promise<Result.Result<Blob, Error>> {
  try {
    const painted = await paintFrame(document, frameId, environment, moment);
    if (Result.isFailure(painted)) return painted;
    const blob = await new Promise<Blob | null>((resolve) => painted.value.toBlob(resolve, "image/png"));
    return blob ? Result.succeed(blob) : Result.fail(new Error("PNG を生成できません"));
  } catch (error) {
    return Result.fail(new Error(`PNG を生成できません: ${errorMessage(error)}`));
  }
}

export interface FrameImage {
  /** `data` は PNG の base64。 */
  image: { mimeType: "image/png"; data: string };
  width: number;
  height: number;
  /** 文書の 1px が画像の何画素になるか。縮小しなければ 1。 */
  scale: number;
}

/** フレームを `renderFramePng` と同じ見た目で描き、長辺が `maxEdge` を超えるときだけ縮小して返す。 */
export async function renderFrameImage(document: Document, frameId: string, maxEdge: number, environment: RenderEnvironment = browserEnvironment): Promise<Result.Result<FrameImage, Error>> {
  try {
    const painted = await paintFrame(document, frameId, environment, {});
    if (Result.isFailure(painted)) return painted;
    let canvas = painted.value;
    const scale = Math.min(1, maxEdge / Math.max(canvas.width, canvas.height, 1));
    if (scale < 1) {
      const reduced = environment.createCanvas();
      reduced.width = Math.max(1, Math.round(canvas.width * scale));
      reduced.height = Math.max(1, Math.round(canvas.height * scale));
      const ctx = reduced.getContext("2d");
      if (!ctx) return Result.fail(new Error("画像を縮小できません"));
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(canvas, 0, 0, reduced.width, reduced.height);
      canvas = reduced;
    }
    const [header, data] = canvas.toDataURL("image/png").split(",");
    // 大きすぎて描けないとき、ブラウザーは中身のない data URI を返す。
    if (header !== "data:image/png;base64" || !data) return Result.fail(new Error("PNG を生成できません"));
    return Result.succeed({ image: { mimeType: "image/png", data }, width: canvas.width, height: canvas.height, scale });
  } catch (error) {
    return Result.fail(new Error(`PNG を生成できません: ${errorMessage(error)}`));
  }
}
