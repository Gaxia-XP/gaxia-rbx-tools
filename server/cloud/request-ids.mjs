/**
 * server/cloud/request-ids.mjs
 * Gives each request of an MCP session an id of its own inside this server. claude.ai may
 * send every request with id 1, from several chats on one session at once
 * (anthropics/claude-ai-mcp issue 539), and the SDK's transport finds the waiting request
 * by id: one chat would get the other's answer, from another PC even, and the other none.
 */

/** Makes `transport` answer with the client's own ids. Returns `inbound(body)`: what to hand to its handleRequest. */
export function withUniqueIds(transport) {
  const clientIds = new Map(); // our id -> the client's, while the request waits
  let last = 0;

  const send = transport.send.bind(transport);
  transport.send = (message, options) => {
    if ("method" in message || !clientIds.has(message.id)) return send(message, options);
    const id = clientIds.get(message.id);
    clientIds.delete(message.id);
    // The transport looks up the request by message.id and writes JSON.stringify(message).
    // Not enumerable, so its check of the message's fields doesn't see it.
    const answer = Object.defineProperty({ ...message }, "toJSON", { value: () => ({ ...message, id }) });
    return send(answer, options);
  };

  function rename(message) {
    if (message?.method === "notifications/cancelled") {
      const meant = [...clientIds].filter(([, id]) => id === message.params?.requestId);
      // Two calls with that id: stopping the wrong one is worse than letting both finish.
      return { ...message, params: { ...message.params, requestId: meant.length === 1 ? meant[0][0] : 0 } };
    }
    if (typeof message?.method !== "string" || !["string", "number"].includes(typeof message.id)) return message;
    clientIds.set(++last, message.id);
    return { ...message, id: last };
  }
  return (body) => (Array.isArray(body) ? body.map(rename) : rename(body));
}
