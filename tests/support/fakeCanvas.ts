import type { PngRenderEnvironment } from "../../src/export/renderEnvironment.ts";

/**
 * PNG の描画先の代わり。確かめたい描画命令だけを `commands` で渡し、ほかの命令は何もしない。
 * 命令の中の `this` から、塗りの色などの今の値を読める。文字は 1 文字 8px の幅で測る。
 */
export function fakeCanvas(commands: Record<string, unknown> & ThisType<Record<string, any>> = {}) {
  const defaults = {
    letterSpacing: "0px", font: "", fillStyle: "", strokeStyle: "", lineWidth: 1,
    measureText: (value: string) => ({ width: value.length * 8 }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
  for (const [name, value] of Object.entries(defaults)) if (!(name in commands)) commands[name] = value;
  const context = new Proxy(commands, {
    get: (target, name, receiver) => name in target ? Reflect.get(target, name, receiver) : () => ({ addColorStop() {} }),
  });
  const canvas = { width: 0, height: 0, getContext: () => context, toBlob: (callback: (blob: Blob) => void) => callback(new Blob(["png"], { type: "image/png" })) };
  commands.canvas = canvas;
  const environment = {
    createCanvas: () => canvas as unknown as HTMLCanvasElement,
    loadImage: async () => ({ naturalWidth: 1, naturalHeight: 1 }) as HTMLImageElement,
  } satisfies PngRenderEnvironment;
  return { canvas, context, environment };
}
