import { document as makeDocument } from "./factories.ts";
import type { PngRenderEnvironment } from "../../src/export/renderEnvironment.ts";
import type { Document, FrameNode } from "../../src/document/types.ts";
import { type PngRenderOptions, renderFramePng } from "../../src/export/framePng.ts";

/** フレーム1つだけの文書を作り、そのフレームを PNG に描く。`resources` には色やコンポーネントなど、フレームが参照するものを渡す。 */
export function renderSingleFramePng(frame: FrameNode, environment: PngRenderEnvironment, resources: Partial<Document> = {}, options: PngRenderOptions = {}) {
  return renderFramePng({ ...makeDocument(frame), ...resources }, frame.id, environment, options);
}
