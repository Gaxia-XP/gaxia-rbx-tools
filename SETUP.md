# คู่มือติดตั้ง Roblox MCP

ระบบนี้ทำอะไร: พิมพ์คำสั่ง (ไทย/อังกฤษ) → AI หลายตัวแบ่งงาน → ผลลัพธ์โผล่ใน Roblox Studio ทันที

```
   คุณ → Orchestrator (Claude Code) → ตกลงดีไซน์กับคุณ → ┌─ Designer (วางแผน + หา reference/concept)
                                                          ├─ Builder  (สร้างแผนที่ 3D)
                                                          ├─ Scripter (เขียนโค้ด)
                                                          ├─ UI       (ทำเมนู/HUD)
                                                          ├─ Animator (rig + animation)
                                                          ├─ FX       (เสียง + VFX)
                                                          ├─ Blender  (ปั้นโมเดล)
                                                          └─ Tester   (เล่นเกมจริงตรวจสอบ)
                                                                   ↓
                                                            Roblox Studio
```

---

> **`<REPO>`** = โฟลเดอร์ที่คุณ clone repo นี้ไว้ (เช่น `C:\dev\Roblox-MCP`)
> แทนที่ `<REPO>` ในทุกคำสั่งด้วย path จริงของคุณ — โดยเฉพาะ `claude mcp add` (ขั้น 5 ทาง A) ที่ต้องใช้ path เต็ม

---

## ทางลัด: ติดตั้งเป็น Claude Code plugin (แนะนำ)

พิมพ์ใน Claude Code:
```
/plugin marketplace add Gaxia-XP/Roblox-MCP
/plugin install roblox-mcp@roblox-mcp
```
รีสตาร์ต Claude Code แล้วพิมพ์ `/roblox-mcp:setup` — skill นี้จะติดตั้ง dependencies และ plugin ของ Studio (พร้อม token) ให้เอง แล้วพาเปิด HTTP ใน Studio และตรวจการเชื่อมต่อ
ได้ครบทั้ง MCP server (`roblox`, `blender`), subagents 8 ตัว และ skills ใช้ได้ทุก project

ถ้าติดตั้งแบบนี้แล้ว ข้ามขั้น 1–5 ด้านล่างได้เลย

---

## ติดตั้งเอง (ครั้งเดียว) — 5 ขั้น

### 1. ตรวจว่ามี Node.js
```powershell
node --version
```
ถ้าไม่เจอ → ดาวน์โหลด LTS จาก https://nodejs.org/

### 2. ติดตั้ง dependencies
```powershell
cd <REPO>\server
npm install
```

### 3. ติดตั้ง Plugin ลง Roblox Studio
ใช้สคริปต์ที่เตรียมไว้:
```powershell
cd <REPO>
.\sync-plugin.ps1
```
หรือคำสั่งสั้นๆ:
```powershell
Copy-Item <REPO>\plugin\RobloxMCP.lua "$env:LOCALAPPDATA\Roblox\Plugins\" -Force
Remove-Item "$env:LOCALAPPDATA\Roblox\Plugins\MultiAIPlugin.lua" -ErrorAction SilentlyContinue   # ชื่อไฟล์เก่าก่อน v7.9.0
```

### 4. เปิด HTTP ใน Roblox Studio
1. File → Studio Settings (Alt+S)
2. หมวด **Security** → **Allow HTTP Requests** = ON
3. ปิดหน้าต่าง

### 5. ลงทะเบียน MCP server กับ AI

**สำหรับ Claude Code:**
```powershell
claude mcp add --scope user roblox node "<REPO>\server\server.mjs"
```
ลงครั้งเดียว ใช้ได้ทุก project — เปิด Claude Code จากที่ไหนก็เจอ

> วิธีนี้ได้แค่ MCP tools — subagents และ skills มากับ plugin เท่านั้น (ดู "ทางลัด" ด้านบน)
> `.mcp.json` ใน repo เป็น config ของ plugin (ใช้ `${CLAUDE_PLUGIN_ROOT}`) ไม่ได้ใช้เป็น project-scoped config แล้ว

---

## 🔒 ความปลอดภัย (อ่านสักครั้ง)

Server เปิดพอร์ต `127.0.0.1:8765` และ plugin จะ **รันคำสั่งที่ได้รับ** (รวมถึง Luau ใดๆ ผ่าน `script` action `run`) นั่นแปลว่าใครก็ตามที่ยิง HTTP มาที่พอร์ตนี้ได้ = สั่งงาน Studio ได้

- **Host check (เปิดอัตโนมัติ):** server รับเฉพาะ request ที่ Host เป็น `127.0.0.1:8765`/`localhost:8765` — กันการโจมตีแบบ DNS-rebinding จากแท็บเบราว์เซอร์
- **Shared-secret token (ออปชัน แนะนำถ้าเครื่องมีหลาย process/หลายผู้ใช้):**
  1. server: ตั้ง env `ROBLOX_MCP_TOKEN` (เช่นใน `.mcp.json` ใส่ `"env": { "ROBLOX_MCP_TOKEN": "ค่าสุ่มยาวๆ" }`)
  2. plugin: เปิด `plugin/RobloxMCP.lua` ตั้ง `local AUTH_TOKEN = "ค่าเดียวกัน"` แล้วรัน `sync-plugin.ps1` + reload plugin
  - ตั้งทั้งสองฝั่งให้ตรงกัน ถ้าตั้งฝั่งเดียว plugin จะต่อไม่ติด (401). เว้นว่างทั้งคู่ = ไม่ใช้ token (ค่าเริ่มต้น)

---

## ใช้งานทุกครั้ง — 2 ขั้น

### 1. เปิด Roblox Studio
Plugin **auto-connect เอง** เมื่อ Studio เปิด — ไม่ต้องคลิกอะไร

ตรวจที่ Output (View → Output):
```
[Roblox MCP] Plugin v7.18.0 started - polling http://127.0.0.1:8765
[Roblox MCP] Connected to http://127.0.0.1:8765
```

คลิกปุ่ม **Roblox MCP** ที่ toolbar เพื่อเปิดแผงของ plugin: ดูสถานะ, กด **Pause** / **Resume**, เลือก AI session ที่ควบคุมหน้าต่างนี้ และดูคำสั่งล่าสุด

### 2. เปิด Claude Code
ถ้าติดตั้งแบบ plugin เปิด Claude Code ใน project ไหนก็ได้ — skill `orchestrator` จะทำงานเองเมื่อสั่งให้สร้าง/แก้เกม

ตรวจ MCP — พิมพ์ `/mcp` ใน Claude Code → ควรเห็น `roblox: connected`
หรือสั่งให้ AI เรียก `studio` action `status`:
```json
{ "pluginConnected": true, "ready": true, "serverVersion": "7.18.0", "plugin": { "version": "7.18.0", ... }, ... }
```
ถ้ามี `hint` บอกว่า plugin เก่ากว่า server → รัน `.\sync-plugin.ps1` (หรือ `/roblox-mcp:setup`) แล้ว reload plugin ใน Studio

**ออปชัน — ให้ AI gen ภาพ concept ได้:** ตั้ง env `OPENAI_API_KEY` หรือ `GEMINI_API_KEY` ก่อนเปิด Claude Code (ไม่ตั้งก็ยังหา reference จากเว็บและวาด sketch ได้)

### 3. สั่งงาน

```
สร้างเกม obby ง่ายๆ มี 5 ด่าน
```
```
ทำเกม simulator เก็บเหรียญแล้วเลเวลขึ้น
```
```
เพิ่มเมนูหลักในเกมที่กำลังเปิดอยู่ มีปุ่ม Play, Settings, Shop
```
```
สร้างบ้านสีน้ำตาลขนาด 20x20 พร้อมประตูที่เปิดได้
```
```
ลองเดินใน Play mode แล้วบอกว่า walkspeed รู้สึกเร็ว/ช้าเกินไปไหม
```

Orchestrator จะ:
1. ส่งให้ **Designer** วางแผน + หา reference / gen concept / วาด sketch
2. ให้คุณเลือกและอนุมัติดีไซน์ก่อน (UI, โมเดล, แผนที่ ไม่สร้างจนกว่าดีไซน์จะชัด)
3. ส่ง **Builder / Scripter / UI / Animator / FX / Blender** ไปทำขนาน
4. ใช้ **Tester** ทดสอบ end-to-end ถ้าจำเป็น
5. รายงานผล

ผลลัพธ์โผล่ใน Studio ทันที — กด Play ทดสอบได้เลย

---

## ปัญหาที่อาจเจอ

| อาการ | ทางแก้ |
|---|---|
| Tool ใดๆ คืน `"timeout"` | สั่ง AI เรียก `studio` action `status` ก่อน — ถ้า `pluginConnected: false` → ตรวจว่า Studio เปิดอยู่ และ Output มี `[Roblox MCP] Connected` หรือไม่ (แผง Roblox MCP จะบอกสาเหตุถ้ายังต่อไม่ติด) |
| Output แจ้ง `Http requests are not enabled` | ลืมเปิด HTTP ในขั้น 4 |
| `design generate` ใช้ไม่ได้ (ไม่มี key) | ตั้ง `OPENAI_API_KEY` หรือ `GEMINI_API_KEY` แล้วเปิด Claude Code ใหม่ — หรือใช้ `design fetch` (reference จากเว็บ) / `design sketch` (วาดเอง) แทน |
| `/mcp` ไม่เห็น `roblox` | ติดตั้งแบบ plugin (ทางลัด) หรือ `claude mcp add --scope user roblox ...` (ขั้น 5) |
| Plugin โหลดเก่า (ฟีเจอร์ใหม่ไม่ขึ้น, error `unknown command`, หรือ `studio status` มี `hint` ว่า plugin เก่ากว่า server) | รัน `.\sync-plugin.ps1` แล้ว reload plugin ใน Studio (Plugins tab → คลิกขวา MultiAIPlugin → Reload) หรือปิด/เปิด Studio |
| ไม่เห็นกลุ่ม Roblox MCP ใน Studio | ไฟล์ `.lua` ไม่ได้อยู่ใน plugins folder → รัน sync-plugin.ps1 |
| Plugin แสดง icon ไม่ได้ (Output มี warning) | ไม่กระทบการทำงาน — แค่ไอคอน |
| ภาพ screenshot จับ taskbar/แอปอื่นปน | `view screenshot` จับเฉพาะหน้าต่าง Studio เสมอ (แม้ถูกบัง) — ถ้าได้ Studio ผิดตัว ดู `warning` แล้วส่ง `studio_target` |
| Server log `FATAL: ...already in use` | มี server.mjs อีกตัวยึดพอร์ต 8765 อยู่ — ปิดตัวเก่า หรือรันตัวใหม่ด้วย env `ROBLOX_MCP_PORT=<พอร์ตอื่น>` (ถ้าเปลี่ยนพอร์ต ต้องชี้ plugin ไปพอร์ตเดียวกันด้วย ไม่งั้นต่อไม่ติด) |

---

## คำสั่งที่มีประโยชน์

### ใน Claude Code
- `/mcp` — สถานะ MCP server
- `/agents` — รายชื่อ subagent
- `Ctrl+C` สองครั้ง — ยกเลิกงานปัจจุบัน

### ใน Roblox Studio
- **Ctrl+Z** — Undo (AI ทุกครั้งห่อด้วย ChangeHistoryService:TryBeginRecording → Undo ใช้ได้)
- **Roblox MCP** ปุ่ม toolbar — เปิด/ปิดแผง (สถานะ, Pause/Resume, AI sessions, คำสั่งล่าสุด)
- **F5** — Play test

### Sync plugin หลังแก้
```powershell
cd <REPO>
.\sync-plugin.ps1
```
แล้ว reload plugin ใน Studio

---

## โครงสร้างไฟล์

```
<REPO>\
├── README.md                      ← overview
├── SETUP.md                       ← ไฟล์นี้
├── CLAUDE.md                      ← คู่มือสำหรับพัฒนา repo นี้ (คำสั่ง orchestrator อยู่ที่ skills/orchestrator)
├── AGENTS.md                      ← คำสั่ง orchestrator สำหรับ agent tool อื่นๆ
├── .claude-plugin/                ← manifest ของ Claude Code plugin + marketplace
├── .mcp.json                      ← MCP config ของ plugin
├── launch.mjs                     ← ติดตั้ง npm deps ครั้งแรกแล้วรัน server
├── sync-plugin.ps1                ← copy plugin → Studio install folder
├── server/
│   ├── server.mjs                 ← MCP server entrypoint + HTTP bridge + dispatch
│   ├── tools.mjs                  ← 18 tool schemas (แต่ละตัวมี `action`)
│   ├── lib/actions.mjs            ← แปลง (tool, action) → คำสั่ง plugin
│   ├── lib/design.mjs             ← design board (fetch/generate/sketch)
│   └── os-tools.mjs               ← Win32/PowerShell helpers (screenshots, input)
├── plugin/
│   └── RobloxMCP.lua          ← Plugin Studio (auto-connect + status)
├── blender/                       ← Blender MCP server (7 tools) + add-on
├── agents/                        ← Claude Code subagents 8 ตัว (designer/builder/scripter/ui/animator/fx/tester/blender-builder)
└── skills/                        ← Claude Code skills (orchestrator, studio-tools, ui-design, modeling, mesh-modeling, animation, audio-vfx, building, scripting, asset-vetting, blender-modeling, setup)
```

แก้ไฟล์ `agents/*.md` ได้เลยถ้าอยากปรับ "นิสัย" ของ AI แต่ละตัว ความรู้เรื่องการใช้ tool ที่ทุกตัวใช้ร่วมกัน (รูปแบบค่า, tool ไหนถูกที่สุด, กฎ Play mode) อยู่ที่ `skills/studio-tools/SKILL.md` ส่วนเทคนิคแต่ละสายงานอยู่ใน skill ของสายนั้น (`ui-design`, `modeling`, `animation`, `audio-vfx`, `building`, `scripting`, `blender-modeling`) และเกณฑ์คัด asset จาก Creator Store อยู่ใน `asset-vetting`
