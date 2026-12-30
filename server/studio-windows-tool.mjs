/**
 * server/studio-windows-tool.mjs
 * What the `studio` tool can do besides for a cloud session that goes through a companion:
 * open and close Studio windows on the PC (companion/windows.mjs runs those), send a
 * place file (server/cloud/place-shelf.mjs) and list the account's PCs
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
/** The account's PCs: this runs in the cloud too. */
export const PCS_ACTION = "pcs";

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
• pcs: the account's paired PCs and which are on. With several, every call of every tool names its PC in \`pc\`: ask the user which this chat works on, then pass the same one always, and to your subagents. PC_NOT_CHOSEN and PC_UNKNOWN: nothing ran.`;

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
          action: { ...properties.action, enum: [...properties.action.enum, ...WINDOW_ACTIONS, UPLOAD_ACTION, PCS_ACTION] },
          place_id: { type: "number", description: "open: the place's id on Roblox." },
          file: { type: "string", description: "upload/open: the place file's name, e.g. \"arena.rbxl\"; not a path." },
          window: { type: "string", description: "close: the window's id from open or windows." },
          discard: { type: "boolean", description: "close: lose unsaved work; only after the user said yes." },
        },
      },
    };
  });
}
