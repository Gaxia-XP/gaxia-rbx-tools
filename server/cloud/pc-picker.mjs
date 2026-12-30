/**
 * server/cloud/pc-picker.mjs
 * Which of the account's PCs a cloud call runs on. An account can have several companions;
 * then every call names its PC in `pc`, and one that doesn't runs nothing. With one PC paired
 * `pc` may be left out, but a call that names another PC is still refused.
 *
 * Nothing here remembers a chat's PC, because the server can't tell chats apart: claude.ai
 * may share one MCP session between several chats of a user, and may replace a session in
 * the middle of a chat. A PC kept per session would send one chat's commands to another's.
 */
import { PCS_ACTION } from "../studio-windows-tool.mjs";

const PC_PARAM = { type: "string", description: "Which PC, by name, when the account has several (studio pcs). The same in every call of a chat." };

/** `tools` with `pc` added to each. */
export function withPc(tools) {
  return tools.map((tool) => ({ ...tool, inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, pc: PC_PARAM } } }));
}

const quoted = (devices) => devices.map(({ name }) => `"${name}"`).join(", ");
const answer = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }], ...(value.code && { isError: true }) });
// As the store compares them: no two of an account's companions have the same.
const nameKey = (name) => String(name).normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();

/** The device called `name`: spelled exactly so, or the only one when case is ignored. */
function find(devices, name) {
  if (typeof name !== "string" && typeof name !== "number") return undefined;
  const alike = devices.filter((device) => nameKey(device.name) === nameKey(name));
  return alike.find((device) => device.name === String(name).trim()) ?? (alike.length === 1 ? alike[0] : undefined);
}

/**
 * For one MCP session. `companions()` resolves to the account's companions, { id, name } each.
 * `openSession(device)` makes the companion session (companion-session.mjs) that runs this
 * session's calls there.
 */
export function createPcPicker({ companions, relay, openSession }) {
  const sessions = new Map(); // device id -> the companion session there
  let turn = Promise.resolve();
  let closed = false;

  const online = ({ id }) => relay.online(id) !== null;

  /** `work(devices)` with the companions of now. One at a time, so that a slow older lookup can't end a newer PC's session. */
  function withDevices(work) {
    turn = turn.catch(() => {}).then(async () => {
      const devices = await companions();
      for (const [id, session] of sessions) {
        if (devices.some((device) => device.id === id)) continue;
        sessions.delete(id);
        session.close();
      }
      return work(devices);
    });
    return turn;
  }

  const refusal = (devices, code, error) => answer({ error, code, pcs: devices.map((device) => ({ name: device.name, online: online(device) })) });

  function notChosen(devices) {
    const on = devices.filter(online);
    const fresh = on.length === 1
      ? `use "${on[0].name}", the only one that is on, and tell the user.`
      : "ask the user which.";
    return refusal(devices, "PC_NOT_CHOSEN",
      `This account has ${devices.length} PCs, so every call says which in \`pc\`; nothing ran. If this chat ran something before, name the PC it ran on, and ask the user when you don't know which that was. If it ran nothing yet, ${fresh} Then send this call again with \`pc\`, and give the same \`pc\` to every later call and to your subagents. A subagent that was given none reports this instead of choosing.`);
  }

  const unknown = (devices, name) => refusal(devices, "PC_UNKNOWN",
    `No paired PC is called ${JSON.stringify(name)}; nothing ran. If this chat worked on it before, it was unpaired: stop and ask the user, since the work so far is on that PC.`);

  /** The PC is off: name the others, which the chat may only go to if the user wants that. */
  function nameOthers(result, pc, devices) {
    const others = devices.filter((device) => device.id !== pc.id && online(device));
    if (!result.isError || others.length === 0) return result;
    let info;
    try { info = JSON.parse(result.content[0].text); } catch { return result; }
    if (info?.code !== "COMPANION_OFFLINE") return result;
    return answer({ ...info, error: `${info.error} ${quoted(others)} ${others.length === 1 ? "is" : "are"} on: ask the user before this chat goes on there.` });
  }

  return {
    /** Whether the account has a companion: then its tool list is the companion's. */
    any: () => withDevices((devices) => devices.length > 0),

    /**
     * Where one tools/call goes: { companion, pc?, run(options) }, or null when it is for the
     * paired Studios. `companion`: whether the account has one. `run` resolves to the call's
     * result, a refusal included.
     */
    pick({ params }) {
      const { pc: name, ...args } = params.arguments ?? {};
      const named = name !== undefined && name !== null && name !== "";
      return withDevices((devices) => {
        const companion = devices.length > 0;
        const given = (result) => ({ companion, run: async () => result });
        if (!companion && !named) return null;
        if (companion && params.name === "studio" && args.action === PCS_ACTION) {
          return given(answer({ pcs: devices.map((device) => ({ name: device.name, online: online(device), ...relay.online(device.id) })) }));
        }
        if (!named && devices.length > 1) return given(notChosen(devices));
        const pc = named ? find(devices, name) : devices[0];
        if (!pc) return given(unknown(devices, name));
        if (!sessions.has(pc.id)) sessions.set(pc.id, openSession(pc));
        const session = sessions.get(pc.id);
        if (closed) session.close(); // the MCP session ended while this waited: nothing runs
        // Without `pc`: a companion's own tools don't know it.
        const call = { params: { ...params, arguments: args } };
        return { companion, pc, run: async (options) => nameOthers(await session.callTool(call, options), pc, devices) };
      });
    },

    close() {
      closed = true;
      for (const session of sessions.values()) session.close();
      sessions.clear();
    },
  };
}
