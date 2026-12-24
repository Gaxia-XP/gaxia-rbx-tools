# Overnight Report — แก้บั๊ก 8 ตัวจากการลอง main ใน Studio
Status: SUCCESS · ✅1 merged · ⏸0 parked · ❌0 tests fail
2026-12-25 02:15 · branch: fix/live-test-bugs (82867f8, merge แล้ว) · session: 20261225-014413-2793416693
Shutdown: handed to 20261224-234321-3225713179 (flow-cli) และ 20261225-011351-443011008 (obby) ซึ่งยังทำงานอยู่

## Scope
"แก้ทั้ง 8 ตัว / แก้ทุกบั๊กในรายงานพร้อมเทสต์ แล้วค่อยคุยเรื่อง release" แล้วสั่ง `/ship-it-and-shutdown`

## Where it stands
- Merged: https://github.com/Gaxia-XP/gaxia-rbx-tools/pull/250 เข้า main ที่ 780fc16 **ยังไม่ออก release ไม่ deploy** และไม่ได้ติดตั้งปลั๊กอินใหม่ในเครื่อง
  1. `playtest stop` หยุดเฉพาะเทสต์ของหน้าต่างที่สั่ง
  2. `build group` แล้ว undo ชิ้นส่วนกลับครบ
  3. undo คืนของที่ลบ, `csg` และของที่ถูกแทน
  4. `script lint` / `script typecheck` อ่านเป็นหน้าละไม่เกิน 900 KB
  5. ปุ่มเปิดแผง admin-panel ย้ายจาก F2 ไป F4
  6. `playtest console` ระหว่างเล่นอ่านจาก server ของเทสต์
  7. `view screenshot` ระหว่างเล่นได้ภาพทั้งหน้าต่างแทน error (เฉพาะ server บนเครื่อง)
  8. `build scatter` ลง Workspace วางได้
- Parked: ไม่มี ไม่มีไฟล์ค้าง commit

## Checks
✅ CI ของ PR 250 ที่ 82867f8: server tests (Node 22) และ Studio plugin
✅ server tests บน Windows: 1858 ผ่าน 34 ข้าม และ `blender-headless` แยกรัน 42 ผ่าน
✅ เทสต์ "a CRLF checkout is not stale…" ไม่ผ่าน 1 ครั้งในรอบใหญ่ เพราะผมแก้ไฟล์ปลั๊กอินระหว่างที่มันรัน รันซ้ำแล้วผ่าน และผ่านใน CI
✅ เทสต์ปลั๊กอินทั้งหมด, compile, type check, selene, skill examples 127 ตัว, local 196 จาก 200
✅ ลองใน Studio เปล่า (โค้ดก่อนรอบแก้สุดท้าย): undo ของ group / ลบ / csg, scatter 12 จาก 12, lint กับ typecheck 229 สคริปต์, ภาพระหว่างเล่น, F4 และ F2
✅ รีวิวอิสระ 2 รอบ รอบสองเจอ 6 จุดที่ยืนยันว่าจริง แก้พร้อมเทสต์แล้ว แต่ไม่ได้ส่งรีวิวรอบสาม
⚠️ Codex review บน PR ไม่ได้ทำ: บัญชีเต็มโควตา
⚠️ CI ของ main หลัง merge ยังไม่จบตอนเขียนรายงาน
❌ ยังไม่ได้ลองใน Play จริง: สัญญาณ stop แบบใหม่, console ที่ส่งไป server ของเทสต์ และการตอบทันทีของข้อ 7 มีแค่เทสต์อัตโนมัติ

## รอเจ้าของตัดสินใจ
1. ติดตั้งปลั๊กอินใหม่เพื่อลอง stop กับ console ใน Play จริงไหม ปลั๊กอินจะโหลดใหม่ในทุกหน้าต่าง Studio ที่เปิดอยู่ ควรลองก่อนออก release
2. แก้ undo อีก 3 จุดไหม เจอจากการอ่านโค้ด ยังไม่ได้ลองจริง สาเหตุเดียวกัน: `uikit retheme` (`plugin/src/uikit.lua`), `script sync` ตอนเปลี่ยนชนิดสคริปต์ (`sync.lua`), `mesh create replace: true` (`mesh-tools.lua`)
3. ออก release เมื่อไร ผู้ใช้จะได้ของที่แก้ก็ต่อเมื่อออกรุ่นใหม่ ตอนนั้นต้องขยับเลขรุ่นเพื่อให้คนที่ใช้ปลั๊กอิน 8.16.0 ได้รับคำเตือนให้อัปเดต

## Next step
  $ git fetch origin && git log --oneline -3 origin/main
  → เห็น 780fc16 อยู่ใน main
  $ gh run list --branch main --limit 1
  → ดูว่า CI ของ main ผ่าน
  ถ้าต้องถอย: `git revert -m 1 780fc16` ใน branch ใหม่แล้วเปิด PR

## Continue with
- gaxia-skills:start-work — ถ้าให้แก้ undo อีก 3 จุด
- gaxia-skills:cut-release — หลังลอง stop กับ console ใน Play จริงแล้ว
