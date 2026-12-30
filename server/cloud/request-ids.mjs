/**
 * server/cloud/request-ids.mjs
 * Gives each request of an MCP session an id of its own inside this server. claude.ai may
 * send every request with id 1, from several chats on one session at once
 * (anthropics/claude-ai-mcp issue 539), and the SDK's transport finds the waiting request
 * by id: one chat would get the other's answer, from another PC even, and the other none.
 */

/** Makes `transport` answer with the client's own ids. Returns `inbound(body)`: what to hand to its handleRequest. */
export function withUniqueIds(transport) {
  const requests = new Map(); // our id -> { id: the client's, running }, until its answer is sent
  let last = 0;

  // Only for a request the transport took; the server's own handler is added to this one.
  transport.onmessage = (message) => {
    const request = "method" in message && requests.get(message.id);
    if (request) request.running = true;
  };

  const send = transport.send.bind(transport);
  transport.send = (message, options) => {
    if ("method" in message || !requests.has(message.id)) return send(message, options);
    const { id } = requests.get(message.id);
    requests.delete(message.id);
    // The transport looks up the request by message.id and writes JSON.stringify(message).
    // Not enumerable, so its check of the message's fields doesn't see it.
    const answer = Object.defineProperty({ ...message }, "toJSON", { value: () => ({ ...message, id }) });
    return send(answer, options);
  };

  function rename(message) {
    if (message?.method === "notifications/cancelled") {
      const meant = [...requests].filter(([, { id, running }]) => running && id === message.params?.requestId);
      // Two calls with that id: stopping the wrong one is worse than letting both finish.
      if (meant.length !== 1) return { ...message, params: { ...message.params, requestId: 0 } };
      const [[ours, request]] = meant;
      request.running = false; // no answer comes for it, unless one is on its way
      return { ...message, params: { ...message.params, requestId: ours } };
    }
    if (typeof message?.method !== "string" || !["string", "number"].includes(typeof message.id)) return message;
    requests.set(++last, { id: message.id, running: false });
    return { ...message, id: last };
  }
  return (body) => (Array.isArray(body) ? body.map(rename) : rename(body));
}
