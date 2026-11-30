# Overnight Report — Roblox-MCP: placeId, union bounds, official generators
Status: PARTIAL · ✅1 merged · ⏸2 parked · ❌0 tests fail (1 live check could not run)
2026-12-01 · branch: report/overnight-2026-12-01 · session: 20261201-033829-54093562
Shutdown: done by this session

## Scope
สั่งผ่าน `/ship-it-and-shutdown` โดยไม่ได้ระบุขอบเขต จึงตีความจากงานค้าง: แก้สองจุดที่แย่ลงใน fix/union-bounds ทดสอบ แล้วส่งสาม branch ตามเกณฑ์ merge/park ทุก branch rebase บน main v7.21.0 แล้ว

## Where it stands
- Merged: PR #173 `fix/broker-placeid`: `studio list` แสดง id จริงของ place (ตรวจใน Studio จริงแล้ว)
- Parked (draft PR #174) `fix/union-bounds`: วัด union ตามรูปจริง และแก้สองจุด (prompt ใช้กล่องตาม Position เหมือน main; duplicate key ของ union)
  - park เพราะทดสอบ prompt ใน Play ไม่ได้ ไม่ได้ติด stop-list
- Parked (draft PR #175) `feat/official-generators`: เปลี่ยน allowlist ของ agent และ tool เหล่านี้อัปโหลด asset เข้าบัญชีผู้ใช้ ยังไม่เคยรันปลั๊กอินเต็มผ่าน CLI (credit หมด)
  - หลัง #174 เข้า ให้ตัดคำเตือนเรื่อง union bounds ใน `skills/studio-tools/references/official-generators.md`

## Checks
✅ CI ของ PR ทั้งสาม (server tests + plugin job)
✅ บนเครื่อง (Windows): server #173 1244 pass, #174 และ #175 1242 pass, 0 fail, 32 skipped ทุกตัว; plugin Luau tests ผ่าน; typecheck ไม่มี diagnostic ใหม่ใน #173, #174
✅ Studio A/B (main กับ #174, ฉาก Part คุม): เส้นทาง 16 ฉาก, เดินจริง, mesh จาก union, duplicate ไม่เตือนผิดแล้ว
❌ prompt fix ใน Play: `RP_DP.Btn's prompt did not fire` ล้มทั้งฉาก Part คุมและโค้ดเดิม 2510a18 ที่เคยผ่าน และ prompt ไม่ขึ้นเลยในฉากวัด จึงน่าจะเป็นสภาพจอ/หน้าต่าง ไม่ใช่โค้ด (ยังไม่พิสูจน์) ก่อนแก้ ยืนยันสองรอบว่า engine ยึด prompt ที่ Position และโค้ดก่อนแก้เปิดประตูไม่ได้
❌ ยังไม่ได้ตรวจสด: place ที่ save ขึ้นคลาวด์กลางคัน

## Known, not fixed (มีอยู่เดิม)
- `playtest walk` อ้อม hazard แล้วยังตายเมื่อเฉี่ยวขอบ ทั้ง Part และ union (H3)
- จากการอ่านโค้ด: union ใน StarterCharacter ทำให้ขนาดตัวผิด (Place.settings, Live.read); รายการ unjudged ยังใช้ Position; hazard กลวงนับเป็นกล่องตัน
- duplicate: union สองชิ้นที่กรอบและ Position เท่ากันแต่รูปต่างกัน ยังถูกนับว่าซ้ำ

## Local state
- Worktrees: C:/dev/roblox-mcp-{placeid,union-bounds,official-gen,overnight}; `blender/package-lock.json` untracked ใน official-gen (ตั้งใจไม่ commit)
- GenTest.rbxlx (place ทดสอบใน temp) ไม่เคย save ของที่ generate ไว้จะหายเมื่อปิดเครื่อง; asset ที่อัปโหลดแล้วยังอยู่ในบัญชี
- ปลั๊กอิน Studio ที่ติดตั้งและ broker ต้องอัปเดต/รีสตาร์ตเองเพื่อใช้ #173 (`.\sync-plugin.ps1`)

## Next step
  $ cd C:\dev\roblox-mcp-union-bounds; gh pr view 174 --web
  → เปิด Studio บนหน้าจอ สร้างประตูที่เปิดด้วย ProximityPrompt บน union ที่ Position ห่างจากรูป 26 studs แล้วรัน `playtest walk`; ถ้าเปิดได้ merge #174

## Continue with
- gaxia-skills:start-work: ทดสอบ prompt แล้วปิด #174
- gaxia-skills:cut-release: ออกเวอร์ชันหลัง #174/#175
