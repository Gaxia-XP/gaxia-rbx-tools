// A first followed run by hand (M2a Task 11). Not kept.
import { buildCourses, connect } from "./bench-lib.mjs";
const names = process.argv.slice(2);
const bench = await connect({ port: 8791, env: { ROBLOX_MCP_BENCH: "1" }, name: "first-run" });
try {
  const studio = await bench.attach("PF-Bench");
  console.log("attached", studio.label);
  const { courses, numbers } = await buildCourses(bench.runLuau);
  console.log(courses.length, "courses;", numbers);
  await bench.call("explore", { action: "snapshot", root: "Workspace", snapshot: "first-run" });
  for (const name of names) {
    const c = courses.find((x) => x.name === name);
    if (!c) { console.log(name, "not found"); continue; }
    const t0 = Date.now();
    const r = await bench.call("playtest", { action: "walk", goal: c.goal, start: c.start, ...(c.course ? { course: c.course } : {}), timeout: 30 }, 150_000);
    console.log(`\n== ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    console.log(r.summary, "| moves:", JSON.stringify((r.moves||[]).filter((m)=>m.kind!=="walk").map((m)=>({to:m.to.split(".").pop(),r:m.result,takeoff:m.takeoff,v:m.takeoff_speed,miss:m.miss}))), r.failed ? "| failed " + JSON.stringify(r.failed) : "");
  }
  const diff = await bench.call("explore", { action: "diff", root: "Workspace", snapshot: "first-run" });
  console.log("\ndiff", JSON.stringify(diff.counts || diff).slice(0, 200));
} catch (err) {
  console.error("first-run:", err && err.stack ? err.stack : err);
  console.error(bench.serverLog.text.slice(-2000));
} finally {
  console.log("closed", await bench.close());
}
process.exit(0);
