// Builds the Gaxia packages bundled with gaxia-rbx-tools from a gaxia-packages checkout.
//
//   node tools/gaxia-payload/build.mjs <gaxia-packages checkout>
//
// The checkout must be clean, with `wally install` run (Packages/ and ServerPackages/).
// Writes:
//   server/assets/gaxia/payload.rbxm      the four roots `script install_gaxia` places
//   server/assets/gaxia/manifest.json     version, commit, sha256 (read by the server)
//   server/assets/gaxia/THIRD_PARTY_*     the bundled libraries' licences
//   skills/gaxia-packages/AGENTS.md + playbooks/   the agent guide, copied as is
// Rojo runs from inside the checkout, so its rokit/aftman shim finds the pinned version.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const src = process.argv[2] && resolve(process.argv[2]);
if (!src || !existsSync(join(src, "wally.toml"))) {
  console.error("usage: node tools/gaxia-payload/build.mjs <gaxia-packages checkout>");
  process.exit(2);
}
if (!existsSync(join(src, "src", "ReplicatedStorage", "__GaxPkgs"))) {
  console.error(`${src} predates the __GaxPkgs rename (no src/ReplicatedStorage/__GaxPkgs): check out a newer commit.`);
  process.exit(1);
}

function run(cmd, args, cwd = src) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (r.status !== 0) {
    console.error(`${cmd} ${args.join(" ")} failed:\n${r.stdout}\n${r.stderr}`);
    process.exit(1);
  }
  return r.stdout.trim();
}

if (run("git", ["status", "--porcelain"])) {
  console.error(`${src} has uncommitted changes: the bundle must match a commit.`);
  process.exit(1);
}
for (const dir of ["Packages", "ServerPackages"]) {
  if (!existsSync(join(src, dir))) {
    console.error(`${src}/${dir} is missing: run \`wally install\` there first.`);
    process.exit(1);
  }
}

const commit = run("git", ["rev-parse", "HEAD"]);
const ref = run("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
const version = readFileSync(join(src, "wally.toml"), "utf8").match(/^version\s*=\s*"([^"]+)"/m)?.[1] ?? "0.0.0";

// The same tree as gaxia-packages' plugin.project.json Payload, without the Companion plugin.
const p = (rel) => join(src, rel).replace(/\\/g, "/");
const project = {
  name: "Payload",
  globIgnorePaths: [
    "**/*.spec.lua", "**/*.spec.luau", "**/*.test.lua", "**/*.test.luau",
    "**/__tests__/**", "**/jest.config.luau", "**/wally.toml", "**/ProfileStoreTest.server.luau",
  ],
  tree: {
    $className: "Folder",
    __GaxPkgs: { $path: p("src/ReplicatedStorage/__GaxPkgs"), Packages: { $path: p("Packages") } },
    __GaxPkgs_Server: { $path: p("src/ServerStorage/__GaxPkgs_Server"), ServerPackages: { $path: p("ServerPackages") } },
    Gaxia_ServerBootstrap: { $path: p("src/ServerScriptService/Gaxia_ServerBootstrap.server.lua") },
    Gaxia_ClientBootstrap: { $path: p("src/StarterPlayer/StarterPlayerScripts/Gaxia_ClientBootstrap.client.lua") },
  },
};

const tmp = mkdtempSync(join(tmpdir(), "gaxia-payload-"));
try {
  const projectFile = join(tmp, "payload.project.json");
  const rbxm = join(tmp, "payload.rbxm");
  writeFileSync(projectFile, JSON.stringify(project, null, 2));
  run(process.env.ROJO ?? "rojo", ["build", projectFile, "-o", rbxm]);

  const out = join(repo, "server", "assets", "gaxia");
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const bytes = readFileSync(rbxm);
  writeFileSync(join(out, "payload.rbxm"), bytes);
  for (const name of ["THIRD_PARTY_NOTICES.md", "THIRD_PARTY_LICENSES"]) {
    if (existsSync(join(src, name))) cpSync(join(src, name), join(out, name), { recursive: true });
  }
  const manifest = {
    name: "Gaxia Packages",
    version,
    commit,
    ref,
    // What `script install_gaxia` stamps on the installed roots (attribute GaxiaBundle).
    bundle: `${version}+${commit.slice(0, 7)}`,
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
    roots: {
      __GaxPkgs: "ReplicatedStorage",
      __GaxPkgs_Server: "ServerStorage",
      Gaxia_ServerBootstrap: "ServerScriptService",
      Gaxia_ClientBootstrap: "StarterPlayer.StarterPlayerScripts",
    },
  };
  writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");

  // The agent guide, so agents read the API of exactly the bundled version.
  const docs = join(repo, "skills", "gaxia-packages");
  rmSync(join(docs, "playbooks"), { recursive: true, force: true });
  cpSync(join(src, "AGENTS.md"), join(docs, "AGENTS.md"));
  cpSync(join(src, "playbooks"), join(docs, "playbooks"), { recursive: true });

  console.log(`Gaxia ${manifest.bundle} (${ref}): payload ${bytes.length} bytes, sha256 ${manifest.sha256.slice(0, 12)}…`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
