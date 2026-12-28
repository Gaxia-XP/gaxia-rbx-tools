// Roblox's Open Cloud assets API on this PC, for tests: nothing reaches Roblox.
import { createServer } from "node:http";

/**
 * @param {import("node:test").TestContext} t
 * @param {{ upload?: (n: number) => number | "cut" | undefined | Promise<number | undefined>, poll?: (operation: string) => number | "failed" | "waiting" | undefined }} [answers]
 *   what an upload (the nth, from 1) or a poll gets instead of a yes: an HTTP status, or how its operation stands. Both can be changed later.
 *   "cut": the connection ends without an answer
 */
export async function fakeRoblox(t, answers = {}) {
  const uploads = [];
  const polls = [];
  const server = createServer(async (req, res) => {
    const say = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    const parts = [];
    for await (const part of req) parts.push(part);
    if (req.method === "POST") {
      const n = uploads.length + 1;
      const { displayName, creationContext: { creator } } = JSON.parse(/\r\n\r\n(\{.*\})\r\n/.exec(Buffer.concat(parts).toString("latin1"))[1]);
      const upload = { name: displayName, creator };
      uploads.push(upload);
      const status = await answers.upload?.(n);
      if (status) upload.status = status;
      if (status === "cut") return req.socket.destroy();
      return status ? say(status, { message: "no" }) : say(200, { operationId: `op${n}` });
    }
    const operation = req.url.split("/").pop();
    polls.push(operation);
    const stands = answers.poll?.(operation);
    if (typeof stands === "number") return say(stands, {});
    if (stands === "failed") return say(200, { done: true, error: { code: 3, message: "moderated" } });
    return say(200, stands === "waiting" ? { done: false } : { done: true, response: { assetId: `90${operation.slice(2)}` } });
  });
  await new Promise((ready) => server.listen(0, "127.0.0.1", ready));
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  /** What openUploader takes as the configured creator: a made-up key, this server's address, and polls that don't wait. */
  const creds = { apiKey: "made-up-key", creatorId: "7", creatorType: "User", baseUrl: `http://127.0.0.1:${server.address().port}`, maxAttempts: 2, initialDelayMs: 1 };
  return { answers, uploads, polls, creds };
}
