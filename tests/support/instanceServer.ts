import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createServer, type ServerResponse } from "node:http";

import type { DocumentSessionInfo, SessionRequest } from "../../src/agent/sessionBridge.ts";

export interface InstanceRequest extends SessionRequest { instanceId: string }

/** アプリの存在の確認（get_instance_info）への応答。実際のアプリでは Rust 側が、画面から知らされた情報に ID と PID を付けて答える。 */
export function instanceInfo(session: DocumentSessionInfo, instanceId: string) {
  return { ok: true, data: { ...session, instanceId, pid: process.pid } };
}

/**
 * 起動中のアプリの代わりの HTTP サーバー。`directory` に登録ファイルを書き、宛先とトークンが合う要求を `answer` に渡す。
 * `answer` が `response` に自分で書き終えなければ、返した値を応答にする。
 */
export async function startInstanceServer(directory: string, answer: (payload: InstanceRequest, response: ServerResponse) => unknown, port = 0) {
  const instanceId = randomUUID();
  const token = randomUUID();
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString());
    response.setHeader("Content-Type", "application/json");
    if (request.headers["x-nodi-token"] !== token || payload.instanceId !== instanceId) {
      response.writeHead(403).end(JSON.stringify({ ok: false, error: "接続先が一致しません" }));
      return;
    }
    const body = await answer(payload, response);
    if (!response.writableEnded) response.end(JSON.stringify(body));
  });
  await new Promise<void>((done) => server.listen(port, "127.0.0.1", done));
  const registration = { instanceId, token, port: (server.address() as { port: number }).port, pid: process.pid };
  const file = join(directory, `${instanceId}.json`);
  await writeFile(file, JSON.stringify(registration));
  return {
    instanceId, file, registration,
    stop: async () => {
      if (!server.listening) return;
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
