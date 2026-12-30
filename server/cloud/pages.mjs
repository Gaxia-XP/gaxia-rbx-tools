/**
 * server/cloud/pages.mjs
 * The cloud server's few web pages, in Thai: home (paired Studios), pair a
 * Studio, the consent page for an MCP client, and plain messages. Every value
 * from outside goes through esc(). No scripts, no outside resources.
 */
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

// Gaxia Crew's look, as in the Studio plugin: "Paper" in the light, "Night print" in the dark.
const STYLE = `
:root{color-scheme:light dark;--sheet:#f6f1e7;--card:#fff;--on:#111827;--muted:#3a4150;--head:#2c40a7;--edge:#2c40a7;--field:#2c40a7;--line:rgba(44,64,167,.28);--w:2px;--r:10px;--dot:rgba(44,64,167,.22);--ok:#0f6b32;--err:#b91c2b;--paper:#fff;--blue:#2c40a7;--pink:#f237a1}
@media (prefers-color-scheme:dark){:root{--sheet:#070b14;--card:#080b13;--on:#fff;--muted:#bcc2cb;--head:#fff;--edge:#454961;--field:#6b7196;--line:#262836;--w:1.5px;--r:16px;--dot:rgba(150,160,211,.24);--ok:#4ade80;--err:#ff7b72;--paper:#f6f1e7}}
*{box-sizing:border-box;margin:0}
html{min-height:100%;background:radial-gradient(var(--dot) 1px,transparent 1.3px) 0 0/14px 14px var(--sheet);-webkit-text-size-adjust:100%}
body{font:500 1rem/1.6 Montserrat,"Segoe UI","Leelawadee UI",system-ui,-apple-system,"Noto Sans Thai",Thonburi,sans-serif;-webkit-font-smoothing:antialiased;max-width:580px;margin:0 auto;padding:48px 25px 64px 20px;color:var(--on);text-wrap:pretty}
b,h1,h2,button,.btn,summary,label{font-weight:700}
h1{display:flex;align-items:center;gap:12px;font-size:1.5rem;line-height:1.35;color:var(--head);text-wrap:balance}h1 svg{flex:none}
h2,.tag{display:inline-block;font-size:.8125rem;line-height:1.4;padding:3px 10px;border-radius:4px;background:var(--paper);color:var(--blue);box-shadow:0 0 0 2px var(--blue)}
h2{margin:36px 0 14px 2px}
.who{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px}
.card{background:var(--card);border:var(--w) solid var(--edge);border-radius:var(--r);box-shadow:5px 5px 0 var(--blue);padding:20px;margin-top:20px}
h2+.card{margin-top:0}
.card>*+*,form>*+*{margin-top:16px}[type=hidden]+*{margin-top:0}
button,.btn,summary{display:inline-flex;align-items:center;justify-content:center;min-height:44px;font-family:inherit;font-size:.9375rem;line-height:1.3;padding:8px 20px;border-radius:99px;border:var(--w) solid var(--edge);background:var(--card);color:var(--on);cursor:pointer;text-decoration:none;white-space:nowrap;transition:transform .12s ease,border-color .15s ease,background-color .15s ease}
.primary{background:var(--pink);border-color:var(--pink);color:#111827}
.danger{color:var(--err)}
.quiet{border-color:transparent;background:none;color:var(--muted);padding:8px 12px;margin-right:-12px}
button:active,.btn:active,summary:active{transform:scale(.96)}
@media (hover:hover){button:hover,.btn:hover,summary:hover{border-color:var(--pink)}.primary:hover{background:#ff5cb5;border-color:#ff5cb5}.danger:hover{border-color:var(--err)}.quiet:hover{border-color:var(--edge)}}
:focus-visible{outline:3px solid var(--on);outline-offset:3px}
.row{display:flex;flex-wrap:wrap;gap:12px}
label{display:block;font-size:.9375rem}
input{display:block;font-family:inherit;font-size:1rem;font-weight:500;line-height:1.4;min-height:48px;padding:10px 14px;margin-top:6px;border-radius:8px;border:var(--w) solid var(--field);background:var(--card);color:var(--on);width:100%}
input::placeholder{color:var(--muted);opacity:.75}
input:focus-visible{outline-offset:1px}
input[aria-invalid]{border-color:var(--err)}
.code,code{font-family:"Roboto Mono",ui-monospace,Consolas,monospace}
input.code{font-size:1.5rem;font-weight:700;letter-spacing:.14em;text-transform:uppercase;min-height:60px}
input.code::placeholder{font-weight:400}
code{display:block;font-size:.9375rem;overflow-wrap:anywhere;padding:10px 14px;border:var(--w) dashed var(--field);border-radius:8px;user-select:all;-webkit-user-select:all;cursor:copy}
.muted,small{color:var(--muted);font-size:.875rem}
.note{display:flex;align-items:center;gap:10px;font-weight:700}.note svg{flex:none}
.ok svg{color:var(--ok)}.err{color:var(--err)}
ol,ul{padding:0;list-style:none}
.steps{counter-reset:s;display:grid;gap:10px}
.steps li{counter-increment:s;display:grid;grid-template-columns:26px 1fr;gap:10px}
.steps li::before{content:counter(s);width:24px;height:24px;margin-top:1px;border-radius:50%;background:var(--blue);color:#fff;font-size:.8125rem;font-weight:700;line-height:24px;text-align:center}
.can li{display:grid;grid-template-columns:16px 1fr;gap:6px}.can li::before{content:"";width:7px;height:7px;margin-top:.55em;border-radius:1px;background:var(--head)}
.list{margin-top:-8px}
.list li{display:flex;align-items:center;justify-content:space-between;gap:12px 16px;padding:12px 0;border-bottom:1px solid var(--line)}
.list li>div{min-width:0;overflow-wrap:anywhere}.list small{display:block}
summary{list-style:none}summary::-webkit-details-marker{display:none}
details[open] summary{display:none}
.island{display:flex;align-items:center;gap:12px;width:min(300px,100%);height:52px;padding:0 18px 0 12px;border-radius:26px;background:#070b14;color:#fff;box-shadow:0 0 0 1.5px #454961;font-size:.9375rem;font-weight:700}
.island i{position:relative;width:10px;height:10px;border-radius:50%;background:#16a34a}
.island i::after{content:"";position:absolute;inset:0;border-radius:50%;border:2px solid #16a34a;opacity:0;animation:ring .9s ease-out .25s 2}
@keyframes ring{from{opacity:1;transform:none}to{opacity:0;transform:scale(3.6)}}
.check{display:flex;align-items:flex-start;gap:10px}.check input{flex:none;width:24px;min-height:24px;margin-top:2px;accent-color:var(--blue)}
.nb{white-space:nowrap}.end{margin-top:24px}
@media (max-width:460px){body{padding-top:28px}h1{font-size:1.1875rem;gap:10px}h1 svg{width:32px;height:32px}.card{padding:18px 16px}.row>*{flex:1 1 auto}.wide{width:100%}}
@media (prefers-reduced-motion:reduce){*,*::after{transition:none!important;animation:none!important}}
`;

const logo = (size) => `<svg width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true"><path d="M35 10 57 22.5V47.5L35 60 13 47.5V22.5Z" fill="#2c40a7"/><g stroke="#111827" stroke-width="3" stroke-linejoin="round"><path d="M32 7 54 19.5 32 32 10 19.5Z" fill="#f6f1e7"/><path d="M54 19.5V44.5L32 57V32Z" fill="#f237a1"/><path d="M10 19.5 32 32V57L10 44.5Z" fill="#2c40a7"/></g></svg>`;
const mark = (path) => `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="${path}"/></svg>`;
const okNote = (inner) => `<p class="note ok" role="status">${mark("m7.5 12.5 3 3 6-6.5")}<span>${inner}</span></p>`;
const errNote = (inner) => `<p class="note err" role="alert" id="err">${mark("M12 7v6M12 16.6v.1")}<span>${inner}</span></p>`;
const HOME = `<p class="end"><a class="btn" href="/">กลับหน้าแรก</a></p>`;

/** `tag`: a sticker beside the heading. */
export function layout(title, body, tag = "") {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#f6f1e7" media="(prefers-color-scheme:light)"><meta name="theme-color" content="#070b14" media="(prefers-color-scheme:dark)">
<meta name="referrer" content="same-origin"><title>${esc(tag ? `${title} ${tag}` : title)}</title><style>${STYLE}</style></head>
<body><h1>${logo(40)}<span>${esc(title)}</span>${tag ? ` <span class="tag">${esc(tag)}</span>` : ""}</h1>${body}</body></html>`;
}

// When a Studio was last seen, in words. The store notes it at most every 5 minutes, so "just now" is wide.
function when(ms) {
  if (!ms) return "ยังไม่เคยเชื่อมต่อ";
  const at = new Date(ms);
  const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  const words = minutes < 10 ? "เมื่อสักครู่"
    : minutes < 60 ? `${minutes} นาทีที่แล้ว`
    : minutes < 24 * 60 ? `${Math.floor(minutes / 60)} ชั่วโมงที่แล้ว`
    : minutes < 30 * 24 * 60 ? `${Math.floor(minutes / (24 * 60))} วันที่แล้ว`
    : at.toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Bangkok" });
  return `ใช้ล่าสุด <time datetime="${at.toISOString()}" title="${at.toISOString().replace("T", " ").slice(0, 16)} UTC">${words}</time>`;
}

export function homePage({ user, devices, mcpUrl, csrf, flash }) {
  if (!user) {
    return layout("Gaxia RBX Tools", `
<div class="card"><p>ให้ AI สั่ง Roblox Studio ของคุณได้จากทุกที่ เริ่มด้วยการล็อกอินด้วยบัญชี Roblox</p>
<a class="btn primary wide" href="/login?return=%2F">ล็อกอินด้วย Roblox</a></div>`, "Cloud");
  }
  const token = `<input type="hidden" name="csrf" value="${esc(csrf)}">`;
  const list = devices.length
    ? `<ul class="list">${devices.map((d) => `<li><div><b>${esc(d.name)}</b><small>${d.kind === "companion" ? "ตัวกลางบนคอม" : "Studio"} · ${when(d.last_seen_at)}</small></div>
<form method="post" action="/devices/revoke">${token}<input type="hidden" name="id" value="${esc(d.id)}">
<button class="danger" type="submit" aria-label="ตัดการเชื่อมต่อ ${esc(d.name)}">ตัดออก</button></form></li>`).join("")}</ul>`
    : `<div><b>ยังไม่มี Studio ที่จับคู่ไว้</b><p class="muted">จับคู่เครื่องแรกก่อน AI ถึงจะสั่ง Studio ได้</p></div>`;
  return layout("Gaxia RBX Tools", `
<div class="who"><p>ล็อกอินเป็น <b>${esc(user.name)}</b></p><form method="post" action="/logout">${token}<button class="quiet" type="submit">ออกจากระบบ</button></form></div>
${flash ? `<div class="card">${okNote(esc(flash))}</div>` : ""}
<h2>Studio ที่จับคู่ไว้</h2><div class="card">${list}
<a class="btn primary wide" href="/pair">${devices.length ? "จับคู่เครื่องใหม่" : "จับคู่ Studio"}</a></div>
<h2>เพิ่มใน Claude</h2><div class="card"><p>ใน Claude เปิด Settings → Connectors → Add custom connector แล้ววางลิงก์นี้</p>
<code>${esc(mcpUrl)}</code><p class="muted">คลิกที่ลิงก์เพื่อเลือกทั้งบรรทัด แล้วคัดลอก</p></div>
<h2>ความปลอดภัย</h2><div class="card"><p>ตัดทุก Studio และให้ AI ทุกตัวล็อกอินใหม่</p>
<details><summary class="danger">ตัดทั้งหมด</summary><form method="post" action="/devices/revoke-all">${token}
<p><b>ตัดทั้งหมดเลยไหม</b> ทุกเครื่องต้องจับคู่ใหม่ ย้อนกลับไม่ได้</p><div class="row"><button class="danger" type="submit">ยืนยัน ตัดทั้งหมด</button><a class="btn" href="/">ยกเลิก</a></div></form></details></div>`, "Cloud");
}

export function pairPage({ user, csrf, code = "", name = "", error = "", kind = "studio", conflict = null }) {
  // A code that came with the link is filled in already: start at the name.
  const atName = code && !error && !conflict;
  const companion = kind === "companion";
  // The same steps for both kinds: the island's Cloud row pairs the companion or, before it, the plugin.
  const steps = `<li><span>ใน Studio คลิก<span class="nb">ไอแลนด์</span> <b>Gaxia RBX Tools</b></span></li>
<li><span>กด <b>Connect</b> ที่แถว <b>Cloud</b> แล้วกด <b>Get a pairing code</b></span></li>
<li><span>ใส่รหัส 8 ตัวที่ได้ที่นี่ ภายใน 10 นาที</span></li>`;
  const ask = conflict
    ? `${errNote(`มีคอมชื่อ &quot;${esc(conflict.name)}&quot; จับคู่อยู่แล้ว ถ้าเป็นคนละเครื่อง ตั้งชื่ออื่น`)}
<label class="check"><input type="checkbox" name="replace" value="${esc(conflict.id)}"><span>เป็นเครื่องเดิม ตัด &quot;${esc(conflict.name)}&quot; ที่จับคู่ไว้ แล้วใช้การจับคู่นี้แทน</span></label>`
    : "";
  return layout(companion ? "จับคู่คอมเครื่องนี้" : "จับคู่ Studio", `
<div class="who"><p>ล็อกอินเป็น <b>${esc(user.name)}</b></p></div>
<div class="card"><ol class="steps">${steps}</ol></div>
<div class="card"><form method="post" action="/pair"><input type="hidden" name="csrf" value="${esc(csrf)}">
${error ? errNote(esc(error)) : ""}${ask}
<label>รหัสจาก Studio<input class="code" name="code" value="${esc(code)}" maxlength="12" placeholder="K7PQ-2XWM" autocomplete="off" autocapitalize="characters" spellcheck="false" required${error ? ` aria-invalid="true" aria-describedby="err"` : ""}${atName ? "" : " autofocus"}></label>
<label>ชื่อเครื่องนี้<input name="name" value="${esc(name)}" maxlength="40" placeholder="เช่น คอมบ้าน" autocomplete="off" required${atName ? " autofocus" : ""}></label>
<button class="primary wide" type="submit">${companion ? "จับคู่คอมเครื่องนี้" : "จับคู่"}</button></form></div>
${HOME}`);
}

/** `pcs`: how many companions the account has now. */
export function pairDonePage({ name, kind = "studio", pcs = 1 }) {
  if (kind === "companion") {
    return layout("จับคู่แล้ว", `<div class="card">${okNote(`จับคู่คอมเครื่องนี้แล้ว (${esc(name)})`)}
<p>กลับไปที่ Studio ได้เลย อีกไม่กี่วินาทีคอมเครื่องนี้จะพร้อมรับคำสั่งจาก AI</p>
${pcs > 1 ? `<p>มีคอมที่จับคู่ไว้ ${pcs} เครื่อง บอก AI ในแต่ละแชตว่าจะใช้เครื่องไหน เช่น &quot;ใช้เครื่อง ${esc(name)}&quot;</p>
<p>ถ้าในนั้นมีเครื่องนี้ในชื่ออื่นด้วย ลบชื่อเดิมได้ที่หน้าแรก</p>` : ""}</div>${HOME}`);
  }
  // The plugin's island as it looks once it connects, so the person knows what to look for.
  return layout("จับคู่แล้ว", `<div class="card">${okNote(`จับคู่ ${esc(name)} แล้ว`)}
<p>กลับไปที่ Studio ได้เลย ไม่กี่วินาที<span class="nb">ไอแลนด์</span>จะขึ้นแบบนี้</p>
<div class="island" role="img" aria-label="ไอแลนด์ใน Studio ขึ้นว่า Connected · Cloud">${logo(32)}<i></i>Connected · Cloud</div></div>${HOME}`);
}

export function consentPage({ user, clientName, requestBlob, csrf }) {
  return layout("อนุญาตให้ AI ใช้ Studio", `
<div class="card"><p><b>${esc(clientName)}</b> ขอสั่ง Roblox Studio ที่จับคู่กับบัญชี <b>${esc(user.name)}</b></p>
<div><p>ถ้าอนุญาต AI จะทำสิ่งเหล่านี้ได้</p><ul class="can"><li>อ่านและแก้เกมที่เปิดใน Studio</li><li>รันสคริปต์</li><li>เริ่มและหยุดการเล่นทดสอบ</li></ul></div>
<form method="post" action="/oauth/authorize"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="request" value="${esc(requestBlob)}">
<div class="row"><button class="primary" type="submit" name="decision" value="approve">อนุญาต</button>
<button type="submit" name="decision" value="deny">ไม่อนุญาต</button></div></form>
<p class="muted">ยกเลิกได้ทุกเมื่อที่หน้าแรก หัวข้อความปลอดภัย → ตัดทั้งหมด</p></div>`);
}

export function messagePage(title, text, { error = false } = {}) {
  return layout(title, `<div class="card">${error ? errNote(esc(text)) : `<p>${esc(text)}</p>`}</div>${HOME}`);
}
