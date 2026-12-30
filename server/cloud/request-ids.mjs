/**
 * server/cloud/request-ids.mjs
 * Gives each request of an MCP session an id of its own inside this server. claude.ai may
 * send every request with id 1, from several chats on one session at once
 * (anthropics/claude-ai-mcp issue 539), and the SDK's transport finds the waiting request
 * by id: one chat would get the other's answer, from another PC even, and the other none.
 */

const CANCELLED = { code: -32000, message: "cancelled; it may have run already, in part or in full: check before sending it again" };

/** Makes `transport` answer with the client's own ids. Returns `inbound(body)`: what to hand to its handleRequest. */
export function withUniqueIds(transport) {
  const running = new Map(); // our id -> the client's, until the answer or a cancel
  let last = 0;

  // Before the server's own handler, with each message that the transport took, in order.
  transport.onmessage = (message) => {
    if (message.method === "notifications/cancelled") {
      const meant = [...running].filter(([, id]) => id === message.params?.requestId);
      // Two calls with that id: stopping the wrong one is worse than letting both finish.
      const ours = meant.length === 1 ? meant[0][0] : 0;
      // MCP wants no answer here, but it lets the transport close the stream and forget the
      // request, and tells a chat whose call another chat's late cancel stopped.
      if (ours) transport.send({ jsonrpc: "2.0", id: ours, error: CANCELLED }).catch(() => {});
      message.params = { ...message.params, requestId: ours };
    } else if ("method" in message && message.id !== undefined) {
      running.set(message.id, JSON.parse(message.id.slice(message.id.indexOf(" "))));
    }
  };

  const send = transport.send.bind(transport);
  transport.send = async (message, options) => {
    if ("method" in message) return send(message, options);
    if (!running.has(message.id)) return; // cancelled, so it has its answer
    const id = running.get(message.id);
    running.delete(message.id);
    // The transport looks up the request by message.id and writes JSON.stringify(message).
    // Not enumerable, so its check of the message's fields doesn't see it.
    const answer = Object.defineProperty({ ...message }, "toJSON", { value() { return { ...this, id }; } });
    try {
      await send(answer, options);
    } catch (e) {
      delete answer.result; // the client is gone, but the transport keeps the message
      throw e;
    }
  };

  /** Our id carries the client's, so that a request the transport refuses leaves nothing here. */
  const rename = (message) => (typeof message?.method === "string" && (typeof message.id === "string" || Number.isInteger(message.id))
    ? { ...message, id: `${++last} ${JSON.stringify(message.id)}` }
    : message);
  return (body) => (Array.isArray(body) ? body.map(rename) : rename(body));
}
