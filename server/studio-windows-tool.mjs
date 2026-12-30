/**
 * server/studio-windows-tool.mjs
 * What the `studio` tool can do besides for a cloud session that goes through a companion:
 * open and close Studio windows on the PC (companion/windows.mjs runs those), send a
 * place file (server/cloud/place-shelf.mjs) and pick the PC this chat works on
 * (server/cloud/pc-picker.mjs). The local tool doesn't have these actions.
 */
export const WINDOW_LIMITS = Object.freeze({
  slots: 3, // windows that cloud sessions opened, on the PC
  fileBytes: 50 * 1024 * 1024,
  linkMinutes: 10, // to start the upload
  keepMinutes: 30, // an uploaded file, in the cloud's memory
});

/** The actions that run in the companion; `upload` runs in the cloud. */
export const WINDOW_ACTIONS = Object.freeze(["open", "close", "windows"]);
export const UPLOAD_ACTION = "upload";
/** Which PC, when the account has several: these run in the cloud too. */
export const PC_ACTIONS = Object.freeze(["pcs", "use_pc"]);

/**
 * A window action's arguments with their types. A chat opened before these actions existed
 * still has the older schema, and its client sends what that doesn't name as text.
 */
export function windowArgs(args) {
  const out = { ...args };
  if (out.discard === "true") out.discard = true;
  if (/^\d+$/.test(out.place_id)) out.place_id = Number(out.place_id);
  return out;
}

const NOTE = `
Studio windows on the PC:
• open: start Studio with \`place_id\` (a place on Roblox this account can edit), or \`file\` (a name you uploaded), or a blank Baseplate, and join it. Takes up to a minute; connecting: true means look again with windows, then join its \`studio\`. At most ${WINDOW_LIMITS.slots} windows opened by cloud sessions at once (SLOTS_FULL): close one first. Windows the person opened don't count.
• windows: the windows cloud sessions opened, with \`window\` ids and free slots.
• close: close \`window\`. UNSAVED: it may hold unsaved work, so ask the user; \`discard: true\` only after they said yes to losing it. IN_USE: another session works there. Close what you no longer need.
• upload: a link to send the place file \`file\` ("arena.rbxl" or .rbxlx, ${WINDOW_LIMITS.fileBytes / 1024 / 1024} MB at most) from your own machine with the \`curl\` it gives; then open with the same \`file\`. For a Rojo project run rojo build first. The window works on a copy: changes don't come back to your file.
Several PCs on one account:
• pcs: the paired PCs, which are on, and which one this chat works on.
• use_pc: work on \`pc\` (its name) from now on: every tool, for this whole chat with its subagents. The user says which PC. PC_NOT_CHOSEN: this chat has no PC yet, or its PC was unpaired; nothing ran. A subagent never calls use_pc: it reports to the main session.`;

/** `tools` with the window actions added to the studio tool. */
export function withWindowActions(tools) {
  return tools.map((tool) => {
    if (tool.name !== "studio") return tool;
    const { properties } = tool.inputSchema;
    return {
      ...tool,
      description: tool.description + NOTE,
      inputSchema: {
        ...tool.inputSchema,
        properties: {
          ...properties,
          action: { ...properties.action, enum: [...properties.action.enum, ...WINDOW_ACTIONS, UPLOAD_ACTION, ...PC_ACTIONS] },
          place_id: { type: "number", description: "open: the place's id on Roblox." },
          file: { type: "string", description: "upload/open: the place file's name, e.g. \"arena.rbxl\"; not a path." },
          window: { type: "string", description: "close: the window's id from open or windows." },
          discard: { type: "boolean", description: "close: lose unsaved work; only after the user said yes." },
          pc: { type: "string", description: "use_pc: the PC's name, as pcs lists it." },
        },
      },
    };
  });
}
