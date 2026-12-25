// A stand-in for the user's flow-cli (`node flow.mjs image …`, 2026-12-25): the same options,
// messages, files and exit codes. FAKE_FLOW picks the case; every call is logged to FAKE_FLOW_LOG.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

// 3x2 white: Flow's own pictures are JPEGs too.
const PICTURE = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAFA3PEY8MlBGQUZaVVBfeMiCeG5uePWvuZHI////////////////////////////////////////////////////2wBDAVVaWnhpeOuCguv/////////////////////////////////////////////////////////////////////////wAARCAACAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/ALQAf//Z", "base64");
const VALUES = { ratio: /^(16:9|3:2|1:1|2:3|9:16)$/, count: /^[1-4]$/, size: /^[12]k$/, ref: /\.(png|jpe?g|webp)$/i, out: /./ };

const [cmd, ...rest] = process.argv.slice(2);
const kind = process.env.FAKE_FLOW || "ok";
const o = { yes: false, input: null };
const keys = Object.keys(process.env).filter((k) => /KEY|TOKEN|SECRET|^OPENAI_|^ROBLOX_/i.test(k));
const log = (event) => appendFileSync(process.env.FAKE_FLOW_LOG, `${JSON.stringify({ event, cmd, ...o, keys, refBytes: o.ref && readFileSync(o.ref).length })}\n`);
function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

for (let i = 0; i < rest.length; i++) {
  const name = rest[i].slice(2);
  if (rest[i] === "--yes") o.yes = true;
  else if (rest[i].startsWith("--") && VALUES[name]) {
    if (!VALUES[name].test(rest[++i] ?? "")) fail(`ค่าของ --${name} ไม่ถูกต้อง: ${rest[i]}`);
    o[name] = rest[i];
  } else if (rest[i].startsWith("--") || o.input !== null) fail(`ไม่รู้จัก argument: ${rest[i]}`);
  else o.input = rest[i];
}
log("start");
if (o.input === null) fail("ต้องใส่ prompt");
if (kind === "busy") fail("มีคำสั่ง flow อื่นทำงานอยู่ (pid 4242) รอให้เสร็จก่อน");
const REFUSAL = 'Flow ปฏิเสธการสร้าง: "กิจกรรมที่ผิดปกติ"';
if (kind === "refused-hang") process.stderr.write(`${REFUSAL}\n`);
if (kind === "hang" || kind === "refused-hang") await sleep(15_000); // ends by itself, so a broken stop leaves nothing behind
await sleep(500); // longer than a process takes to start, so runs that overlap show in the log
if (kind === "refused-stdout") {
  console.log("Google says: unusual activity");
  process.exit(1);
}
mkdirSync(o.out, { recursive: true });
const failed = {
  refused: REFUSAL,
  "refused-late": `${"pw:api a line of the browser's log\n".repeat(60)}${REFUSAL}`,
  credits: "จะใช้ 12 เครดิต ถ้ายอมให้ใส่ --yes",
  "signed-out": `locator.click: Timeout 20000ms exceeded.\nCall log:\n\u001b[2m  - waiting for getByRole('tab', { name: /โปรเจ็กต์/ })\u001b[22m\n${"  - <div class=\"a long list\"> intercepts pointer events\n".repeat(60)}`,
}[kind];
if (failed) {
  const shot = join(o.out, "window.png");
  writeFileSync(shot, PICTURE);
  fail(`${failed}\nภาพหน้าจอ: ${shot}`);
}
if (kind !== "empty") {
  const file = join(o.out, "20261225010101-1.jpg");
  writeFileSync(file, PICTURE);
  console.log(file);
}
log("end");
