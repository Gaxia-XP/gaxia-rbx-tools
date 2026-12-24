/**
 * Version handshake between the MCP servers and the Studio plugin / Blender add-on.
 * Only major.minor must match: patch releases don't change the command protocol,
 * so a 7.0.0 plugin next to a 7.0.1 server is fine and gets no hint.
 */

function release(version) {
  const m = /^(\d+)\.(\d+)(?:\.|$)/.exec(String(version ?? ""));
  return m ? [Number(m[1]), Number(m[2])] : null;
}

const label = (version) => {
  const r = release(version);
  return r ? `v${r[0]}.${r[1]}` : null;
};

/** -1 if `client` is an older major.minor than `server`, 1 if newer, 0 if the same.
 *  A missing or malformed client version counts as older. */
export function compareRelease(client, server) {
  const c = release(client);
  const s = release(server);
  if (!c) return -1;
  if (!s) return 0;
  return Math.sign(c[0] - s[0] || c[1] - s[1]);
}

const PARTS = {
  plugin: {
    name: "Studio plugin",
    reinstall: "Run the gaxia-rbx-tools:setup skill (or sync-plugin.ps1), then reload the plugin in Studio.",
  },
  addon: {
    name: "Blender add-on",
    reinstall: "Reinstall blender/addon/GaxiaRbxTools_Blender.py in Blender (Edit > Preferences > Add-ons > Install), then enable it.",
  },
  companion: {
    name: "companion on the PC",
    reinstall: "Run the gaxia-rbx-tools:setup skill on that PC to update it.",
  },
};

/** The hint to show for this pair of versions, or null when they're compatible.
 *  `kind` is "plugin" (Studio), "addon" (Blender) or "companion". */
export function versionHint(kind, clientVersion, serverVersion) {
  const order = compareRelease(clientVersion, serverVersion);
  if (order === 0) return null;
  const part = PARTS[kind];
  const client = label(clientVersion);
  const named = client ? `${part.name} (${client})` : part.name;
  const server = `this MCP server (${label(serverVersion)})`;
  if (order < 0) return `The ${named} is older than ${server}. ${part.reinstall}`;
  return `The ${named} is newer than ${server}. Update the gaxia-rbx-tools plugin in your MCP client, then restart it.`;
}
