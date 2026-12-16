/**
 * server/cloud/pages.mjs
 * The cloud server's few web pages, in Thai: home (paired Studios), pair a
 * Studio, the consent page for an MCP client, and plain messages. Every value
 * from outside goes through esc(). No scripts, no outside resources.
 */
export function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const STYLE = `
body{font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;max-width:560px;margin:40px auto;padding:0 16px;line-height:1.6;color:#1b1b1f;background:#fafafa}
h1{font-size:1.4rem}h2{font-size:1.1rem;margin-top:2rem}
.card{background:#fff;border:1px solid #ddd;border-radius:10px;padding:16px 18px;margin:12px 0}
button,.btn{font:inherit;padding:8px 16px;border-radius:8px;border:1px solid #888;background:#fff;cursor:pointer;text-decoration:none;color:inherit;display:inline-block}
button.primary,.btn.primary{background:#1f6feb;border-color:#1f6feb;color:#fff}
button.danger{border-color:#c62828;color:#c62828}
input{font:inherit;padding:8px;border-radius:8px;border:1px solid #888;width:100%;box-sizing:border-box;margin:4px 0 12px}
input.code{font-family:ui-monospace,Consolas,monospace;font-size:1.4rem;letter-spacing:.2em;text-transform:uppercase}
code{background:#eee;padding:2px 6px;border-radius:4px;word-break:break-all}
.muted{color:#666;font-size:.9rem}.err{color:#c62828}.ok{color:#2e7d32}
ul{padding-left:0;list-style:none}li{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #eee}
form.inline{display:inline;margin:0}
`;

export function layout(title, body) {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="same-origin"><title>${esc(title)}</title><style>${STYLE}</style></head>
<body><h1>${esc(title)}</h1>${body}</body></html>`;
}

const when = (ms) => (ms ? new Date(ms).toISOString().replace("T", " ").slice(0, 16) + " UTC" : "ยังไม่เคย");

export function homePage({ user, devices, mcpUrl, csrf, flash }) {
  if (!user) {
    return layout("Gaxia RBX Tools บนคลาวด์", `
<div class="card"><p>ให้ AI สั่ง Roblox Studio ของคุณได้จากที่ไหนก็ได้ ต้องล็อกอินด้วยบัญชี Roblox ก่อน</p>
<a class="btn primary" href="/login?return=%2F">ล็อกอินด้วย Roblox</a></div>`);
  }
  const rows = devices.length
    ? devices.map((d) => `<li><span><b>${esc(d.name)}</b><br><span class="muted">ใช้ล่าสุด ${esc(when(d.last_seen_at))}</span></span>
<form class="inline" method="post" action="/devices/revoke"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="id" value="${esc(d.id)}">
<button class="danger" type="submit">ตัดการเชื่อมต่อ</button></form></li>`).join("")
    : `<p class="muted">ยังไม่มี Studio ที่จับคู่ไว้</p>`;
  return layout("Gaxia RBX Tools บนคลาวด์", `
${flash ? `<p class="ok">${esc(flash)}</p>` : ""}
<p>ล็อกอินเป็น <b>${esc(user.name)}</b></p>
<div class="card"><b>ลิงก์สำหรับเพิ่มใน Claude (Custom connector)</b><br><code>${esc(mcpUrl)}</code></div>
<h2>Studio ที่จับคู่ไว้</h2><div class="card"><ul>${rows}</ul>
<p><a class="btn primary" href="/pair">จับคู่ Studio เครื่องใหม่</a></p></div>
<h2>ความปลอดภัย</h2><div class="card">
<form method="post" action="/devices/revoke-all"><input type="hidden" name="csrf" value="${esc(csrf)}">
<p class="muted">ตัดทุก Studio และให้ AI ทุกตัวต้องล็อกอินใหม่</p><button class="danger" type="submit">ตัดทั้งหมด</button></form></div>
<form method="post" action="/logout"><input type="hidden" name="csrf" value="${esc(csrf)}"><p><button type="submit">ออกจากระบบ</button></p></form>`);
}

export function pairPage({ user, csrf, code = "", name = "", error = "" }) {
  return layout("จับคู่ Studio", `
<p>ล็อกอินเป็น <b>${esc(user.name)}</b></p>
<div class="card"><p>กดปุ่ม <b>Cloud</b> ในแถบ Gaxia RBX Tools ใน Studio แล้วใส่รหัส 8 ตัวที่ขึ้นมาที่นี่ รหัสใช้ได้ 10 นาที</p>
${error ? `<p class="err">${esc(error)}</p>` : ""}
<form method="post" action="/pair"><input type="hidden" name="csrf" value="${esc(csrf)}">
<label>รหัสจาก Studio<input class="code" name="code" value="${esc(code)}" maxlength="12" autocomplete="off" required autofocus></label>
<label>ตั้งชื่อเครื่องนี้ (เช่น คอมบ้าน)<input name="name" value="${esc(name)}" maxlength="40" required></label>
<button class="primary" type="submit">จับคู่</button></form></div>
<p><a href="/">กลับหน้าแรก</a></p>`);
}

export function pairDonePage({ name }) {
  return layout("จับคู่แล้ว", `<div class="card"><p class="ok">จับคู่ <b>${esc(name)}</b> แล้ว</p>
<p>กลับไปที่ Studio ได้เลย ปลั๊กอินจะเชื่อมเองในไม่กี่วินาที</p></div><p><a href="/">กลับหน้าแรก</a></p>`);
}

export function consentPage({ user, clientName, requestBlob, csrf }) {
  return layout("อนุญาตให้ AI ใช้ Studio", `
<div class="card"><p><b>${esc(clientName)}</b> ขอสั่ง Roblox Studio ที่จับคู่กับบัญชี <b>${esc(user.name)}</b></p>
<p class="muted">มันจะอ่านและแก้เกมที่เปิดใน Studio, รันสคริปต์ และเริ่ม/หยุดการเล่นทดสอบได้ ยกเลิกได้ทุกเมื่อจากหน้าแรก (ตัดทั้งหมด)</p>
<form method="post" action="/oauth/authorize"><input type="hidden" name="csrf" value="${esc(csrf)}"><input type="hidden" name="request" value="${esc(requestBlob)}">
<button class="primary" type="submit" name="decision" value="approve">อนุญาต</button>
<button type="submit" name="decision" value="deny">ไม่อนุญาต</button></form></div>`);
}

export function messagePage(title, text, { error = false } = {}) {
  return layout(title, `<div class="card"><p class="${error ? "err" : ""}">${esc(text)}</p></div><p><a href="/">กลับหน้าแรก</a></p>`);
}
