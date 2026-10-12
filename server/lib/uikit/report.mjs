/**
 * server/lib/uikit/report.mjs
 * The one reply shape every uikit action returns (spec 4.4):
 *   {status: PASS | NEEDS | WAIT_SCREEN, made, left_out, fixed, issues, tell_user}
 * Each issue is {code, path, screens?, say, next}; `next` names one exact
 * change. At most 10 issues are listed; the rest are counted.
 */
import { FAILING } from "./verify.mjs";

export const MAX_ISSUES = 10;
export const WORLD_FAILING = Object.freeze(["world_text_small", "world_overlap", "world_footprint", "world_input", "world_no_limit", "world_hidden"]);
/** Findings only the kit can see (Studio's lint never reports them): repair has nothing for them, so they reach the reply. */
export const KIT_ONLY = Object.freeze(["window_overlap", "scroll_hidden", "cut_item", "world_close"]);
const FAILS = new Set([...FAILING, ...WORLD_FAILING, ...KIT_ONLY, "kit_bug", "spec_error", "exists", "no_theme", "studio"]);

/** Does this finding stop a PASS? (Notes such as offset_size never do.) */
export const isFailing = (code) => FAILS.has(code);

const num = (detail, re) => {
  const m = re.exec(detail ?? "");
  return m ? Number(m[1]) : null;
};

/** The one change that clears a finding on a node the kit didn't make (or couldn't repair). */
export function nextFor(issue) {
  const p = issue.path;
  switch (issue.code) {
    case "text_overflow": return `make ${p} wider (Size X), or shorten its Text`;
    case "small_target": return `give ${p} a UISizeConstraint with MinSize 44,44, or set its Size to at least 44x44 px`;
    case "off_screen": return `move ${p} inside the screen: set AnchorPoint and Position to the same Scale corner (for example 1,1 and 1,0,1,0)`;
    case "overlap": return `move ${p} so it no longer covers its sibling, or put both in a UIListLayout`;
    case "low_contrast": return `set ${p}.TextColor3 to the theme's text colour for its background`;
    case "crowded": {
      const have = num(issue.say, /^(-?\d+) px/), keep = num(issue.say, /keep (\d+) px/);
      return have !== null && keep !== null ? `move ${p} ${keep - have} px further from its neighbour, or give their parent a UIListLayout with Padding` : `move ${p} further from its neighbour`;
    }
    case "near_edge": return `move ${p} at least 4 px inside its parent's edge, or let it break out by a quarter of its size`;
    case "lopsided": return `centre ${p}'s content (UIListLayout HorizontalAlignment Center), or size ${p} to its content`;
    case "world_text_small": return `raise the TextSize of ${p}, or lower its GUI's MaxDistance`;
    case "world_overlap": return `raise ${p} above its neighbour (BillboardGui.SizeOffset Y 1.1), or move one of them`;
    case "world_footprint": return `shorten the text in ${p}, or lower its TextSize (not under 12)`;
    case "world_input": return `move ${p} into StarterGui and set its Adornee to the part`;
    case "world_hidden": return `set ${p}.MaxDistance to at least 40, or lower its SizeOffset`;
    case "world_no_limit": return `set ${p}.MaxDistance (60 for a nameplate, 200 for a marker)`;
    case "window_overlap": return "build both Panels in one uikit build (the kit lays them side by side), or put their content in one Panel";
    case "scroll_hidden": return `move ${p} out of the scrolling content (put Buttons that end a Panel last)`;
    case "world_close": return "nothing to change in the spec; tell the user the kit has a bug here (a world label without its size cap up close) and report it to its developers";
    case "cut_item": return "nothing to change in the spec; tell the user the kit has a layout bug here (a grid's window must end under a whole row) and report it to its developers";
    default: return issue.next ?? `fix ${p}`;
  }
}

/** One issue for the reply. `fixable` issues carry their own `next` (from the kit's repairs). */
export function issueOf(i) {
  return { code: i.code, path: i.path ?? i.at ?? i.id, ...(i.screens?.length ? { screens: i.screens } : {}), say: i.say ?? i.detail ?? i.problem, next: i.next ?? i.fix ?? nextFor({ ...i, say: i.say ?? i.detail }), ...(i.example ? { example: i.example } : {}) };
}

function sentence(made, leftOut) {
  if (!made.length) return null;
  const names = made.map((p) => p.split(".").slice(-1)[0]);
  const out = [`Built ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}`];
  if (leftOut.length) out.push(`left out ${leftOut.map((l) => l.what).join("; ")}`);
  return `${out.join("; ")}.`;
}

/**
 * @param {{made?: string[], leftOut?: object[], fixed?: string[], issues?: object[], asleep?: boolean, extra?: object}} r
 */
export function reply({ made = [], leftOut = [], fixed = [], issues = [], asleep = false, extra = {} }) {
  const failing = issues.filter((i) => isFailing(i.code));
  const status = asleep ? "WAIT_SCREEN" : failing.length ? "NEEDS" : "PASS";
  const listed = (asleep ? [] : failing).slice(0, MAX_ISSUES).map(issueOf);
  const out = {
    status, made, left_out: leftOut, fixed, issues: listed,
    ...(failing.length > MAX_ISSUES && !asleep ? { more_issues: failing.length - MAX_ISSUES } : {}),
    tell_user: status === "PASS" ? sentence(made, leftOut) : null,
    ...extra,
  };
  if (asleep) out.next = "Studio laid the UI out at 0x0: its display is asleep. Wake it, then call uikit check (don't build again).";
  return out;
}
