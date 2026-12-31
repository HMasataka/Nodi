import type { FrameMoment } from "../../src/export/exportedFrame.ts";
import { document as makeDocument } from "./factories.ts";
import type { RenderEnvironment } from "../../src/export/renderEnvironment.ts";
import { renderFramePng } from "../../src/export/framePng.ts";
import type { Document, FrameNode } from "../../src/document/types.ts";

/** フレーム1つだけの文書を作り、そのフレームを PNG に描く。`resources` には色やコンポーネントなど、フレームが参照するものを渡す。 */
export function renderSingleFramePng(frame: FrameNode, environment: RenderEnvironment, resources: Partial<Document> = {}, options: FrameMoment = {}) {
  return renderFramePng({ ...makeDocument(frame), ...resources }, frame.id, environment, options);
}
