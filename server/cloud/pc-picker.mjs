/**
 * server/cloud/pc-picker.mjs
 * Which of the account's PCs one cloud chat (one MCP session) works on. An account can
 * have several companions; a call goes to exactly one. With one paired it is that one. With
 * several, nothing runs (PC_NOT_CHOSEN) until the chat picks with studio use_pc, also when
 * only one is on: the choice is in memory, so this may be a chat whose MCP session ended,
 * and what it does next (a delete, a shell command) may be meant for a PC that is off now.
 * For the same reason a chat that worked on a PC is never moved when that is off or unpaired.
 */

const quoted = (devices) => devices.map(({ name }) => `"${name}"`).join(", ");
const answer = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }], ...(value.code && { isError: true }) });
// As the store compares them: no two of an account's companions have the same.
const nameKey = (name) => String(name).trim().toLowerCase();

/**
 * `companions()` resolves to the account's companions, { id, name } each. `openSession(device)`
 * makes the companion session (companion-session.mjs) that runs this chat's calls there.
 */
export function createPcPicker({ companions, relay, openSession }) {
  const sessions = new Map(); // device id -> this chat's session there
  let current = null; // the PC this chat works on
  let lost = null; // the name of the one it worked on, once that is unpaired
  let several = false; // the account had more than one while this chat ran
  let turn = Promise.resolve();
  let closed = false;

  const online = ({ id }) => relay.online(id) !== null;
  const named = (devices, name) => devices.find((device) => nameKey(device.name) === nameKey(name));

  /** `work(devices)` with the companions of now. One at a time, so that a slow older lookup can't undo a newer choice. */
  function withDevices(work) {
    turn = turn.catch(() => {}).then(async () => {
      const devices = await companions();
      for (const [id, session] of sessions) {
        if (devices.some((device) => device.id === id)) continue;
        sessions.delete(id);
        session.close();
      }
      if (current && !devices.some(({ id }) => id === current.id)) {
        lost = current.name;
        current = null;
      }
      if (devices.length > 1) several = true;
      return work(devices);
    });
    return turn;
  }

  function notChosen(devices) {
    const on = devices.filter(online);
    const use = 'studio with action "use_pc" and pc "<its name>"';
    let error;
    if (lost !== null) {
      error = `The PC "${lost}" that this chat worked on isn't paired any more; nothing ran. Ask the user how to go on: the work so far is on that PC. `
        + (devices.length > 0 ? `Once they name another PC, call ${use}.` : "They can pair it again under the same name, or start a new chat.");
    } else if (on.length === 1) {
      error = `This chat hasn't picked one of the account's ${devices.length} PCs; nothing ran. Only "${on[0].name}" is on. If this chat worked on another one before, stop and tell the user. If not, call ${use}, tell the user which PC you use, and send this call again.`;
    } else {
      error = `This chat hasn't picked one of the account's ${devices.length} PCs; nothing ran. If it worked on one of them before, pick the one it used last. If not, ask the user which. Then call ${use}.`;
    }
    return answer({
      error: `${error} A subagent doesn't pick: it reports this to the main session.`,
      code: "PC_NOT_CHOSEN",
      pcs: devices.map((device) => ({ name: device.name, online: online(device) })),
    });
  }

  /** Where a call goes: { pc }, or { refused } with the result to give. */
  function choose(devices) {
    if (!current && lost !== null) {
      current = named(devices, lost) ?? null; // paired again
      if (!current) return { refused: notChosen(devices) };
      lost = null;
    }
    if (current) return { pc: current };
    const on = devices.filter(online);
    if (devices.length === 1) {
      current = on[0] ?? null; // while it is off nothing runs there: another PC may still come
      return { pc: devices[0] };
    }
    if (on.length === 0) {
      return { refused: answer({ error: `None of this account's PCs is on: ${quoted(devices)}. Nothing ran. Turn one on and sign in to Windows; the companion starts by itself.`, code: "COMPANION_OFFLINE" }) };
    }
    return { refused: notChosen(devices) };
  }

  function list(devices) {
    return answer({
      pcs: devices.map((device) => ({ name: device.name, online: online(device), ...relay.online(device.id), current: device.id === current?.id })),
    });
  }

  function use(devices, name) {
    const device = typeof name === "string" || typeof name === "number" ? named(devices, name) : undefined;
    if (!device) {
      return { result: answer({ error: "use_pc needs `pc`: the name of one of these PCs. Nothing changed.", code: "PC_UNKNOWN", pcs: devices.map((d) => ({ name: d.name, online: online(d) })) }) };
    }
    current = device;
    lost = null;
    const isOn = online(device);
    return {
      pc: device,
      result: answer({
        ok: true, pc: device.name, online: isOn,
        note: isOn
          ? "Every call of this chat runs on this PC from now on, Blender and shell too. Its Studio windows are others: start with studio status."
          : "Every call of this chat goes to this PC from now on, but it is off, so they fail. Turn it on and sign in to Windows; the companion starts by itself.",
      }),
    };
  }

  /** The chat's PC is off: name the others, which the chat may only move to if the user wants that. */
  function nameOthers(result, pc, devices) {
    const others = devices.filter((device) => device.id !== pc.id && online(device));
    if (!result.isError || others.length === 0) return result;
    let info;
    try { info = JSON.parse(result.content[0].text); } catch { return result; }
    if (info?.code !== "COMPANION_OFFLINE") return result;
    return answer({ ...info, error: `${info.error} ${quoted(others)} ${others.length === 1 ? "is" : "are"} on: ask the user before you move this chat there with studio use_pc.` });
  }

  return {
    /** Whether the account has a companion: then its calls and its tool list are the companion's. */
    any: () => withDevices((devices) => devices.length > 0),

    /**
     * Where one tools/call goes: { pc?, run(options) }, or null when the account has no
     * companion (and none that this chat could be meant for). `run` resolves to the call's result; a choice or a refusal is made already.
     */
    pick({ params }) {
      const { name, arguments: args } = params;
      const action = name === "studio" ? args?.action : undefined;
      const given = ({ pc, result }) => ({ pc, run: async () => result });
      return withDevices((devices) => {
        // The directly paired Studio may be on another PC still. With one PC that has always been the way on.
        if (devices.length === 0) return several && lost !== null ? given({ result: notChosen(devices) }) : null;
        if (action === "pcs") return given({ result: list(devices) });
        if (action === "use_pc") return given(use(devices, args.pc));
        const { pc, refused } = choose(devices);
        if (refused) return given({ result: refused });
        if (!sessions.has(pc.id)) sessions.set(pc.id, openSession(pc));
        const session = sessions.get(pc.id);
        if (closed) session.close(); // the chat ended while this waited: nothing runs
        return { pc, run: async (options) => nameOthers(await session.callTool({ params }, options), pc, devices) };
      });
    },

    close() {
      closed = true;
      for (const session of sessions.values()) session.close();
      sessions.clear();
    },
  };
}
