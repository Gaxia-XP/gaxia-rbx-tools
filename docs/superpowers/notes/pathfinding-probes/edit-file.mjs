// Runs a Luau file in the Edit mode of the bench place (the dev plugin on port 8791) and prints what it returns.
//   node docs/superpowers/notes/pathfinding-probes/edit-file.mjs <file.luau> [place]
import { readFileSync } from "node:fs";
import { connect } from "../../../../server/bench/bench-lib.mjs";
const [file, place = "PF-Bench"] = process.argv.slice(2);
const bench = await connect({ port: 8791, env: { ROBLOX_MCP_BENCH: "1" }, name: "edit-file" });
try {
  await bench.attach(place);
  const res = await bench.runLuau(readFileSync(file, "utf8"));
  console.log(typeof res === "string" ? res : JSON.stringify(res));
} finally {
  await bench.close();
}
