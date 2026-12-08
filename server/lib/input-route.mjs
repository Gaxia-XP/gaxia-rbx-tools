/**
 * server/lib/input-route.mjs
 * playtest input: VirtualInput first, the real OS mouse and keyboard second.
 *
 * VirtualInput reaches the play client through Roblox's own Studio MCP
 * (`official`: user_keyboard_input / user_mouse_input, datamodel Client). It
 * never moves the user's mouse, works with Studio covered, types whole strings
 * and clicks a GUI by its path. OS input (os-tools.mjs SendInput) takes over
 * the user's machine and needs screen pixels.
 *
 *   mode unset   virtual, else OS when virtual can't start (no official server,
 *                no Studio, no play client) or the steps need screen pixels
 *   "virtual"    virtual only; x/y are game-view pixels
 *   "os"         OS only
 *
 * A virtual run that fails after its first call has already sent input, so it
 * stops there instead of sending everything again through the OS.
 */

/** Step types only VirtualInput can do. */
export const VIRTUAL_ONLY = new Set(["text", "scroll"]);
const OS_TYPES = new Set(["key_press", "key_hold", "key_down", "key_up", "mouse_click", "mouse_move", "mouse_drag", "wait"]);
const KEY_ALIAS = { Enter: "Return" };
const MAX_WAIT_MS = 10_000;
const MAX_SCROLL = 20;

const num = (v) => typeof v === "number" && Number.isFinite(v);
const hasGui = (a) => typeof a.gui === "string" && a.gui.trim() !== "";

/**
 * A GUI path as the official tools take it (it starts at game, LocalPlayer or
 * Workspace): PlayerGui.X and StarterGui.X are the player's PlayerGui.X, and a
 * bare name path is under PlayerGui.
 */
export function guiPath(p) {
  const s = String(p).trim();
  if (/^(game|LocalPlayer|Workspace)\./.test(s)) return s;
  if (/^(PlayerGui|StarterGui)\./.test(s)) return `LocalPlayer.PlayerGui.${s.slice(s.indexOf(".") + 1)}`;
  return `LocalPlayer.PlayerGui.${s}`;
}

function waits(ms) {
  const out = [];
  let left = Math.max(0, Math.round(ms));
  do {
    const w = Math.min(left, MAX_WAIT_MS);
    out.push({ action: "wait", wait_time_ms: w });
    left -= w;
  } while (left > 0);
  return out;
}

/**
 * The official calls for `actions`: {groups: [{tool, actions}]}, or {reason,
 * index} for the first step VirtualInput can't take. `coords`: x/y are
 * game-view pixels (mode "virtual"); otherwise they are screen pixels, which
 * only the OS route understands.
 */
export function virtualPlan(actions, { coords = false } = {}) {
  const groups = [];
  const add = (device, steps) => {
    const tool = device === "mouse" ? "user_mouse_input" : "user_keyboard_input";
    const last = groups.at(-1);
    if (last && (last.tool === tool || device === "any")) last.actions.push(...steps);
    else groups.push({ tool: device === "any" ? "user_keyboard_input" : tool, actions: [...steps] });
  };
  const pos = (a, x = "x", y = "y") => {
    if (hasGui(a)) return { instance_path: guiPath(a.gui) };
    if (coords && num(a[x]) && num(a[y])) return { x: a[x], y: a[y] };
    return null;
  };
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i] ?? {};
    const key = KEY_ALIAS[a.key] ?? a.key;
    const fail = (reason) => ({ reason, index: i });
    switch (a.type) {
      case "key_press":
      case "key_down":
      case "key_up":
        if (typeof key !== "string" || !key) return fail(`step ${i + 1}: ${a.type} needs \`key\``);
        add("keyboard", [{ action: { key_press: "keyPress", key_down: "keyDown", key_up: "keyUp" }[a.type], key_code: key }]);
        break;
      case "key_hold":
        if (typeof key !== "string" || !key) return fail(`step ${i + 1}: key_hold needs \`key\``);
        add("keyboard", [{ action: "keyDown", key_code: key }, ...waits((num(a.duration) ? a.duration : 1) * 1000), { action: "keyUp", key_code: key }]);
        break;
      case "text":
        if (typeof a.text !== "string") return fail(`step ${i + 1}: text needs \`text\``);
        add("keyboard", [{ action: "textInput", text_inputs: a.text }]);
        break;
      case "wait":
        add("any", waits((num(a.duration) ? a.duration : 0.5) * 1000));
        break;
      case "mouse_click":
      case "mouse_move": {
        if (a.type === "mouse_click" && a.button === "middle") return fail(`step ${i + 1}: VirtualInput has no middle button`);
        const at = pos(a);
        if (!at) return fail(`step ${i + 1}: x/y are screen pixels; give \`gui\` (or mode "virtual" with game-view x/y) for VirtualInput`);
        add("mouse", [a.type === "mouse_move" ? { action: "moveTo", ...at } : { action: "mouseButtonClick", mouse_button: a.button ?? "left", ...at }]);
        break;
      }
      case "mouse_drag": {
        if (a.button === "middle") return fail(`step ${i + 1}: VirtualInput has no middle button`);
        const from = coords && num(a.from_x) && num(a.from_y) ? { x: a.from_x, y: a.from_y } : null;
        const to = coords && num(a.to_x) && num(a.to_y) ? { x: a.to_x, y: a.to_y } : null;
        if (!from || !to) return fail(`step ${i + 1}: mouse_drag takes screen pixels; use mode "virtual" with game-view from/to for VirtualInput`);
        const button = a.button ?? "left";
        add("mouse", [
          { action: "moveTo", ...from }, { action: "mouseButtonDown", mouse_button: button },
          { action: "moveTo", ...to }, { action: "mouseButtonUp", mouse_button: button },
        ]);
        break;
      }
      case "scroll": {
        const n = Math.round(num(a.amount) ? a.amount : 1);
        if (n === 0) return fail(`step ${i + 1}: scroll needs a non-zero \`amount\``);
        const at = pos(a);
        const steps = at ? [{ action: "moveTo", ...at }] : [];
        for (let k = 0; k < Math.min(Math.abs(n), MAX_SCROLL); k++) {
          if (k > 0) steps.push({ action: "wait", wait_time_ms: 50 });
          steps.push({ action: n > 0 ? "scrollUp" : "scrollDown" });
        }
        add("mouse", steps);
        break;
      }
      default:
        return fail(`step ${i + 1}: unknown type ${JSON.stringify(a.type)}`);
    }
  }
  return { groups };
}

/** Why the OS route can't run `actions`, or null. */
export function osBlocker(actions) {
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i] ?? {};
    if (VIRTUAL_ONLY.has(a.type)) return `step ${i + 1}: ${a.type} needs VirtualInput`;
    if (!OS_TYPES.has(a.type)) return `step ${i + 1}: unknown type ${JSON.stringify(a.type)}`;
    if ((a.type === "mouse_click" || a.type === "mouse_move") && !(num(a.x) && num(a.y))) {
      return `step ${i + 1}: OS input needs screen x/y${hasGui(a) ? " (it can't find a GUI path)" : ""}`;
    }
  }
  return null;
}

/**
 * Run playtest input. deps.virtual(tool, args) -> {ok:true, text} | {ok:false,
 * error}; deps.os(actions) -> the OS result (throws on failure).
 */
export async function runInput(actions, mode, { virtual, os }) {
  const runOS = (extra = {}) => {
    const blocked = osBlocker(actions);
    if (blocked) return { error: "input_failed", why: blocked, ...extra, hint: "VirtualInput is needed for this: check official (Studio's MCP server on, a play test running), then repeat." };
    return { ...os(actions), via: "os", ...extra };
  };
  if (mode === "os") return runOS();

  const plan = virtualPlan(actions, { coords: mode === "virtual" });
  if (plan.reason) {
    if (mode === "virtual") return { error: "virtual_input_failed", why: plan.reason };
    return runOS({ virtual_skipped: plan.reason });
  }

  const results = [];
  for (let g = 0; g < plan.groups.length; g++) {
    const { tool, actions: steps } = plan.groups[g];
    const r = await virtual(tool, { actions: steps, datamodel_type: "Client" });
    if (r.ok) {
      results.push(r.text);
      continue;
    }
    if (g > 0) {
      return {
        error: "virtual_input_stopped", virtual_error: r.error, calls_done: g, calls: plan.groups.length,
        hint: "Part of the input was sent. Check the game (view screenshot) before repeating the rest; mode \"os\" uses the real mouse.",
      };
    }
    if (mode === "virtual") return { error: "virtual_input_failed", virtual_error: r.error };
    return runOS({ virtual_error: r.error });
  }
  return { ok: true, via: "virtual", executed: actions.length, results };
}
