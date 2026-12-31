# Gaxia RBX Tools (v8.23.0)

🇬🇧 [English README](README.md)

### v8.23.0 — ตีโดนตามที่ผู้เล่นเห็น ด้วย Hitbox

- **โมดูลใหม่ Hitbox ใน Gaxia Packages:** ตีโดนตามที่ผู้เล่นเห็นบนจอตัวเอง แม้เน็ตช้า เซิร์ฟเวอร์ย้อนดูตำแหน่งเป้าได้ไม่เกิน 0.5 วินาที แล้วตัดสินดาเมจเอง ใช้ได้กับผู้เล่น มอนสเตอร์ และกับดักที่เคลื่อนที่ เกมที่ไม่ได้เรียกใช้ทำงานเหมือนเดิม มีคู่มือพร้อมโค้ดตัวอย่างให้ agent (`playbooks/game/hitboxes.md`) (#288)
- **คู่มือ Gaxia บอกถูกแล้วว่าอะไรเริ่มเองตอนเปิดเซิร์ฟเวอร์:** 10 แพ็กเกจ เช่น Monetization และ Settings ไม่เริ่มเองเมื่อติดตั้งด้วย `script install_gaxia` เดิมคู่มือบอกว่าเริ่มเสมอ (#288)
- **cloud จับคู่ได้หลายเครื่องต่อบัญชี:** จับคู่เครื่องใหม่แล้วเครื่องเดิมยังอยู่ แต่ละแชตบอก AI ว่าจะใช้เครื่องไหน เปิดใช้บน cloud แล้ว ไม่ต้องอัปเดตตัวกลางหรือ plugin ยังไม่ได้ลองกับคอมสองเครื่องจริง (#289)
- **ยังไม่ได้ทดสอบ:** Hitbox ชุดนี้ลองใน Studio ด้วยผู้เล่นคนเดียวแบบไม่จำลองเน็ตช้า การวัดแบบสองคนบน 4G และ 3G ทำไว้ก่อนแก้เรื่องข้อมูลเสียจาก client

**อัปเดต:** เกมที่มี Gaxia อยู่แล้วยังใช้ชุดเดิม จนกว่าจะสั่ง `script install_gaxia` แบบ `force` ซึ่งทับสิ่งที่แก้ไว้ในโฟลเดอร์ Gaxia ถ้าใช้แชต cloud ให้ติดตั้งตัวกลาง (companion) ซ้ำ จึงจะได้ Hitbox ส่วน plugin ใน Studio และ add-on ของ Blender ไม่มีอะไรเปลี่ยนนอกจากเลขรุ่น

### v8.22.1 — undo คืนโค้ดในสคริปต์ได้แล้ว

- **undo ย้อนข้อความในสคริปต์ได้แล้ว:** `instance undo` และ `redo` หลัง `script write` หรือ `script edit` คืนโค้ดเดิมให้ เดิมไปย้อนขั้นก่อนหน้าแทน แล้วสคริปต์ยังเป็นโค้ดใหม่ ถ้ามีคนแก้สคริปต์นั้นไปแล้วจะไม่เขียนทับ แต่บอกว่าตัวไหนคืนไม่ได้และเพราะอะไร จำได้ 50 ขั้นล่าสุดที่เขียนสคริปต์ (#285)
- **คู่มือแมพแบบ studs บอกด้านที่ถูกแล้ว:** หลังคาและทางลาดที่ agent สร้างจากคู่มือนี้มีปุ่ม studs บนด้านลาด เดิมด้านลาดเรียบ (#284)
- **undo ยังไม่คืนให้:** โค้ดที่ `script run` เขียนเอง คำสั่งที่ล้มกลางทาง และขั้นที่ทำก่อนโหลด plugin ใหม่
- **ยังไม่ได้ทดสอบ:** กด Ctrl+Z บนแป้นพิมพ์จริง ลองแล้วเฉพาะคำสั่ง undo และ redo ของ Studio

**อัปเดต:** ต้องอัปเดต plugin ใน Studio จึงจะได้ undo ใหม่ ถ้าใช้แชต cloud ให้ติดตั้งตัวกลาง (companion) ซ้ำด้วย ไม่อย่างนั้นหลัง undo ต้องอ่านสคริปต์ใหม่ก่อนแก้ต่อ ส่วน add-on ของ Blender ไม่มีอะไรเปลี่ยนนอกจากเลขรุ่น

### v8.22.0 — แชต cloud เห็นรูปที่อยู่บนเครื่องคุณ

- **คำสั่งใหม่ `shell picture`:** แชต cloud เปิดดูไฟล์รูปบนเครื่องคุณได้ เช่น รูปที่สั่ง flow-cli สร้าง เดิมเห็นแค่ข้อความบอกว่าไฟล์อยู่ไหน รูปที่เกิน 1 MB หรือด้านยาวเกิน 1,568 px ส่งเป็นสำเนาที่เล็กลง ไฟล์จริงไม่ถูกแก้ (#282)
- **กติกาเดียวกับ `shell`:** ใช้ได้เมื่อคุณเปิด `allow-shell` บนเครื่องไว้เท่านั้น และทุกรูปที่อ่านมีบันทึกใน `shell.log`
- **ข้อจำกัด:** ดูได้เฉพาะรูป (PNG, JPEG, GIF, WebP, BMP) ยังดูวิดีโอไม่ได้ และ WebP ต้องไม่เกิน 1 MB

**อัปเดต:** ติดตั้งตัวกลาง (companion) ซ้ำ ถ้ายังเป็นรุ่นเก่า คำสั่งนี้จะตอบ `COMPANION_OUTDATED` ส่วน plugin ใน Studio และ add-on ของ Blender ไม่มีอะไรเปลี่ยนนอกจากเลขรุ่น

### v8.21.1 — หน้าต่าง Studio ที่ cloud เปิด เซฟอัตโนมัติได้ไม่ชนกัน

- **Baseplate เปล่าที่ cloud เปิดเซฟอัตโนมัติได้เสมอ:** แต่ละหน้าต่างเปิดจากไฟล์ชื่อของตัวเอง เดิมทุกหน้าต่างใช้ชื่อไฟล์กู้คืนเดียวกัน จึงขึ้น "Failed to obtain a file lock" เมื่อมี Studio อื่นเปิดไฟล์นั้นอยู่ ส่วน place เปล่าที่คุณกด File → New เองยังใช้ชื่อเดิม (#279)
- **อัปเดตตัวกลางได้แม้ยังเปิด Studio ไว้:** หน้าต่างที่ cloud เปิดไม่จับโฟลเดอร์รุ่นเก่าของตัวกลางไว้แล้ว ตัวติดตั้งจึงลบโฟลเดอร์นั้นได้ (#280)
- **ยังไม่ได้ทดสอบ:** เปิด Baseplate เปล่าด้วยตัวกลางรุ่นนี้ใน Studio จริง

**อัปเดต:** ติดตั้งตัวกลาง (companion) ซ้ำเพื่อให้ได้ทั้งสองข้อ ส่วน cloud, plugin ใน Studio และ add-on ของ Blender ไม่มีอะไรเปลี่ยนนอกจากเลขรุ่น

### v8.21.0 — แปลง mockup เป็น GUI ใน Studio และ playtest แตะจอได้หลายนิ้ว

- **แปลงหน้า mockup ที่คุณอนุมัติแล้วเป็น ScreenGui (`ui convert`):** อ่านหน้า HTML มือถือกับเดสก์ท็อป สร้างเป็น GUI จริงใน Studio แล้วส่งภาพหน้าเว็บเทียบกับ Studio ให้ดู คุณตรวจบนหน้าเว็บครั้งเดียว พอบอกว่าผ่านก็อัปโหลดรูปและสร้างให้เลย รูปเดิมไม่ถูกอัปโหลดซ้ำเอง และไม่สร้างทับ GUI ที่มีคนแก้ไว้ ใช้ได้เฉพาะในเครื่อง ต้องมี Chrome หรือ Edge (#273)
- **playtest แตะจอได้หลายนิ้ว:** `playtest input` เดินด้วยปุ่มอนาล็อกพร้อมกดปุ่มอื่น แตะหลายจุดพร้อมกัน และซูมสองนิ้วได้ (#277)
- **คลิกตรงปุ่มบนมือถือที่มีรอยบาก:** เดิม iPhone 17 Pro ใน Device Simulator คลิกพลาดทุกปุ่ม ตอนนี้โดนครบทั้ง 9 ปุ่มที่ลอง (#263)
- **เห็นชัดขึ้นว่า agent กดอะไร:** ปุ่มและเคอร์เซอร์ตอนทดสอบวาดใหม่ มีปุ่มที่กดพร้อมกันและลำดับการคลิก (#270)
- **คู่มือ:** ชี้ไปยัง Dash, คำลอย, `Spring.Bouncy` และเพลงของ Gaxia Packages (#272)
- **ยังไม่ได้ทดสอบ:** มือถือจริง, `ui convert` บน macOS และหลังบันทึก place แล้วเปิดใหม่

**อัปเดต:** ต้องอัปเดต plugin ใน Studio จึงจะใช้ `ui convert` และการแตะจอได้ ส่วน add-on ของ Blender ไม่มีอะไรเปลี่ยนนอกจากเลขรุ่น

### v8.20.2 — cloud รอ Studio ปิดนานพอ และชุด Gaxia Packages ใหม่

- **ปิด place ใหญ่แล้วไม่แจ้งผิดว่าปิดไม่สำเร็จ:** ตัวกลาง (companion) รอ Studio ปิดได้ถึง 30 วินาที เดิมรอแค่ 5 วินาที จึงตอบ `CLOSE_FAILED` ทั้งที่ Studio ปิดไปแล้ว (#274)
- **ชุด Gaxia Packages ที่แถมมาใหม่ขึ้น:** มี `Gaxia.Dash`, คำลอยและวงแหวนตอนลงพื้น, `Spring.Bouncy` และตั้งเสียงกับความเร็วเพลงแยกแต่ละเพลงได้ ส่วน `Net` ฝั่ง client แจ้ง error เมื่อส่งค่าที่ส่งไม่ได้ เกมที่ติดตั้ง Gaxia ไว้แล้วยังใช้ชุดเดิม (#269)
- **ยังไม่ได้ทดสอบ:** `script install_gaxia` ด้วยชุดใหม่นี้ใน Studio จริง และการปิด place จริงด้วยตัวกลางรุ่นนี้

**อัปเดต:** ติดตั้งตัวกลางซ้ำเพื่อให้ได้เวลารอใหม่ ส่วน cloud, plugin ใน Studio และ add-on ของ Blender ไม่มีอะไรเปลี่ยนนอกจากเลขรุ่น

### v8.20.1 — cloud ปิดหน้าต่างแบบทิ้งงาน และเปิด place ด้วย id ได้จากแชตเก่า

- **แชตที่เปิดไว้ก่อน v8.20.0 ใช้คำสั่งหน้าต่างได้ครบ:** แชตแบบนั้นยังจำรายการคำสั่งเก่า จึงส่ง `discard` และ `place_id` มาเป็นข้อความ เดิมถูกปฏิเสธแม้คุณยอมให้ทิ้งงานแล้ว ตอนนี้ cloud แปลงให้ถูกชนิด (#271)

**อัปเดต:** แก้ที่ cloud ตัวกลาง v8.20.0 ใช้ต่อได้ ไม่ต้องติดตั้งซ้ำ ส่วน plugin ใน Studio และ add-on ของ Blender เปลี่ยนแค่เลขรุ่น

### v8.20.0 — cloud เปิด Studio เองได้ และส่งไฟล์ place มาเปิดได้

- **Claude บน claude.ai เปิด Studio บนคอมของคุณเองได้:** เปิด place ด้วย id, เปิด Baseplate เปล่า หรือเปิดไฟล์ที่ส่งมา ผ่านตัวกลาง (companion) เปิดพร้อมกันได้สูงสุด 3 หน้าต่าง นับเฉพาะที่ cloud เปิดเอง ถ้าเต็มต้องปิดสักอันก่อน หน้าต่างที่คุณเปิดไม่นับ และ cloud ปิดไม่ได้ (#267)
- **งานที่อาจยังไม่เซฟไม่หาย:** cloud จะไม่ปิดหน้าต่างที่ถูกแก้ไขแล้วจนกว่าคุณจะยอมให้ทิ้งงาน แม้เพิ่งเซฟไปก็ยังถาม เพราะ Studio ไม่บอก plugin ว่าเซฟแล้ว (#267)
- **ส่งไฟล์ place จากเครื่องของ cloud:** `studio upload` ให้ลิงก์ใช้ครั้งเดียวสำหรับ `.rbxl` หรือ `.rbxlx` ไม่เกิน 50 MB แล้วเปิดด้วย `studio open` ไฟล์ที่เปิดเป็นสำเนา สิ่งที่แก้ไม่กลับไปที่ cloud (#267)
- **skill ใหม่ `procedural-models`:** ของชิ้นเดียวที่ปรับตามขนาดได้ ลากแผงขายของให้กว้างขึ้นแล้วได้ชั้นกับโหลเพิ่ม ไม่ใช่ถูกยืด (#264)
- **ปั้นโมเดลด้วย Luau ใน `mesh-modeling`:** ปั้นครั้งเดียว อบเงาลงในสี แล้วส่งเข้าเกมเป็น mesh สำเร็จ พร้อม kit `code-models` (#265)
- **ยังไม่ได้ทดสอบ:** การเปิด Studio และส่งไฟล์จาก claude.ai จริงทั้งเส้น กับการเปิด place ที่คุณเป็นเจ้าของด้วย id

**อัปเดต:** อัปเดต plugin ใน Claude แล้วติดตั้งตัวกลางซ้ำ ถ้าตัวกลางยังเก่า คำสั่งเปิด Studio จะตอบ `COMPANION_OUTDATED` ส่วน plugin ใน Studio และ add-on ของ Blender เปลี่ยนแค่เลขรุ่น

### v8.19.0 — สร้างรูป concept ด้วยแพ็กเกจ ChatGPT หรือ Google ที่มีอยู่แล้ว

- **`design generate` สร้างรูปด้วยแพ็กเกจที่คุณจ่ายอยู่แล้ว:** ใช้ Codex CLI กับแพ็กเกจ ChatGPT ก่อน ถ้าใช้ไม่ได้จะเปลี่ยนไปใช้ Antigravity CLI (`agy`) กับแพ็กเกจ Google ให้เอง พร้อมบอกว่าทำไมตัวแรกใช้ไม่ได้ ใส่รูปอ้างอิงจากบอร์ดได้ (#249, #256)
- **ใช้สคริปต์ Google Flow ของคุณเองได้:** ตั้ง `ROBLOX_MCP_FLOW_CLI` เป็นที่อยู่ของสคริปต์ แล้ว Flow จะถูกใช้ก่อน Codex การสั่ง Flow ด้วยสคริปต์อาจทำให้บัญชี Google ถูกจำกัด (#249)
- **คู่มือท่าพุ่ง (dash) ใน `scripting`:** ท่าพุ่งที่ได้ระยะเท่าเดิมทุกครั้งแม้เน็ตช้าหรือเครื่องกระตุก พร้อม module ที่คัดลอกไปใช้ได้ (#261)
- **สิ่งที่เปลี่ยนไป:** ตั้ง `OPENAI_API_KEY` หรือ `GEMINI_API_KEY` ไว้เฉย ๆ จะไม่ถูกใช้แล้ว เพราะคิดเงินต่อรูป ถ้าอยากใช้แบบเดิมให้ตั้ง `ROBLOX_MCP_IMAGE_PROVIDER` เป็น `openai` หรือ `gemini` ด้วย
- **ยังไม่ได้ทดสอบกับของจริง:** การเปลี่ยนจาก Flow ไป Codex และ `agy` บน macOS กับ Linux

**อัปเดต:** อัปเดต plugin ใน Claude แล้วรัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) และ reload plugin ใน Studio ถ้าอยากสร้างรูป ให้ติดตั้ง Codex CLI (`npm install -g @openai/codex`) แล้วรัน `codex login` ส่วน plugin ใน Studio และ add-on ของ Blender เปลี่ยนแค่เลขรุ่น

### v8.18.0 — มังกรน้ำแข็งพร้อมใช้ และอัปโหลดเข้ากลุ่มเจ้าของเกม

- **แม่แบบมังกรน้ำแข็งใน `roblox-creatures`:** โมเดลมีกระดูก 16 ท่า เอฟเฟกต์ และเสียงครบ สั่ง `script install kit="ice-dragon"` หรือใช้ `make.py new` สร้างสำเนาไว้ดัดแปลงเป็นมังกรตัวอื่น มีคู่มือ playbook และข้อควรระวังมาด้วย (#257)
- **`asset upload` และ `animation publish` เข้ากลุ่มที่เป็นเจ้าของเกมที่เปิดอยู่:** จากเดิมไฟล์ไปอยู่กับผู้ใช้ ทำให้เกมของกลุ่มโหลดไม่ได้ ถ้าเปิด Studio หลายหน้าต่างและยังไม่ได้เลือก จะไม่อัปโหลดและให้ระบุ `studio_target` (#258)
- **Studio ไม่วาดภาพระหว่างทดสอบ:** `studio-tools` บอก agent ให้เช็กก่อนว่าจอติดอยู่และหน้าต่าง Studio ไม่ได้ถูกย่อ พร้อมคำสั่งเช็ก (#259)
- **ควรรู้:** ถ้าเชื่อม Studio อยู่ `asset upload` ต้องรอ Studio นั้นตอบ ถ้า Studio ไม่ว่างหรือ plugin เก่าเกินไป จะไม่อัปโหลดและบอกเหตุผล

**อัปเดต:** อัปเดต plugin ใน Claude แล้วรัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) และ reload plugin ใน Studio ส่วน plugin ใน Studio และ add-on ของ Blender เปลี่ยนแค่เลขรุ่น

### v8.17.1 — undo คืนของครบขึ้น และ Toast อ่านง่ายบนมือถือ

- **undo คืนของครบขึ้น:** undo หลัง `uikit retheme`, `script sync` ที่เปลี่ยนชนิดสคริปต์ และ `mesh create` แบบ `replace: true` ได้ของเดิมกลับมาครบ จากเดิมที่ลูกของสคริปต์ ของที่ใส่ใน GUI ด้วยมือ และ joint ในชิ้นต้นทางหายไป (#254)
- **Toast ใน `ui-handbook`:** ตัวหนังสือไม่เล็กกว่า 14 px แล้ว ข้อความยาวขึ้นเป็นสองบรรทัด และตั้ง `max` เป็น 0 แล้วไม่ค้าง เกมที่คัดลอก Toast ไปใช้แล้วต้องคัดลอกไฟล์ใหม่เอง (#253)
- **ควรรู้:** `script sync` หนึ่งครั้งยังเป็น undo หลายขั้นเหมือนเดิม ต้องกด undo ให้ครบทุกขั้น

**อัปเดต:** อัปเดต plugin ใน Claude แล้วรัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) และ reload plugin ใน Studio add-on ของ Blender เปลี่ยนแค่เลขรุ่น

### v8.17.0 — แผงแอดมินพร้อมใช้ และ undo คืนของที่ลบได้

- **skill ใหม่ `admin-panel`:** แผงแอดมินสำเร็จรูปสำหรับทุกเกม มียศและสิทธิ์ 30 คำสั่ง และ 4 หน้าตา สั่ง `script install kit="admin-panel"` แล้วกด Play ได้เลย ปุ่มเปิดคือ F4 สั่งได้จาก server ในเครื่องเท่านั้น (#164, #250)
- **skill ใหม่ `previewing-game-scenes`:** ทำภาพฉากจากมุมกล้องของผู้เล่นกับแผนผังจากด้านบน ให้เลือกก่อนเริ่มสร้างใน Studio ต้องมี Blender (#198)
- **ชุดแจ้งเตือนสไตล์ studs:** ภาพ ไอคอน และ component `StudNotify` พร้อมใช้ อยู่ใน `ui-handbook` รูปยังไม่ได้อยู่บน Roblox ต้องอัปโหลดเองก่อนใช้ (#248)
- **undo คืนของที่หายได้:** undo หลัง `build group`, การลบ และ `csg` ได้ชิ้นส่วนกลับมา จากเดิมที่หายไปเลย (#250)
- **เทสต์ใน Studio แม่นขึ้น:** `playtest stop` หยุดเฉพาะเทสต์ของหน้าต่างที่สั่ง รวมถึงเทสต์ที่กด Play เอง และ `playtest console` อ่าน log ของเทสต์ที่กำลังรัน ถ้าอ่านไม่ได้จะบอกว่าเป็น log ของหน้า Edit (#250, #251)
- **`script lint` และ `script typecheck` กับเกมใหญ่:** อ่านเกมที่มีสคริปต์รวมเกิน 1 MB ได้แล้ว (#250)
- **ข้อแก้อื่น:** `build scatter` วางของลงใน `Workspace` ได้ และ `view screenshot` ระหว่างเทสต์ใช้ภาพทั้งหน้าต่างแทนเมื่อถ่ายแบบปกติไม่ได้ (#250)
- **`design generate`:** เปลี่ยนโมเดลเริ่มต้นเป็น `gpt-image-2.6-flare` และ `gemini-nano-banana-3` เพราะ `gpt-image-1` ปิดไปแล้ว (#247)
- **Claude ไม่ข้ามเครื่องมือเงียบ ๆ:** ถ้าเครื่องมือใช้ไม่ได้ จะบอกคุณและให้เลือกก่อนใช้วิธีที่ด้อยกว่า (#246)
- **สำหรับคนแก้ plugin นี้:** โค้ดของ plugin ใน Studio แยกเป็นส่วนใน `plugin/src/` แล้วรวมด้วย `node plugin/build.mjs` ส่วน `server/lib` กับ `server/test` จัดเป็นโฟลเดอร์ตามงาน (#243, #245)
- **ยังไม่ได้แก้:** undo ยังอาจไม่คืนของเดิมหลัง `uikit retheme`, `script sync` ที่เปลี่ยนชนิดสคริปต์ และ `mesh create` แบบ `replace: true`
- **ยังไม่ได้ทดสอบ:** `design generate` กับ API จริง, แผงแอดมินบนมือถือและกับผู้เล่นจริงหลายคน, เทสต์ในเกมที่ publish แล้ว, macOS และโหมด Server & Clients

**อัปเดต:** อัปเดต plugin ใน Claude แล้วรัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) และ reload plugin ใน Studio ถ้าใช้ตัวกลาง ให้ติดตั้งซ้ำด้วย ไม่อย่างนั้น `playtest console` จะยังทำงานแบบเดิม จากนั้นเปิดแอป Claude ใหม่ add-on ของ Blender เปลี่ยนแค่เลขรุ่น

### v8.16.0 — ส่งของในเกมจาก client ไป server ผ่าน Net ได้

Gaxia Packages ที่มาพร้อมกันอัปเป็นรุ่นล่าสุด (`1.0.0+7d53550`):

- **`Net` รับ Instance จาก client ได้:** ใส่ `allowInstances = true` ใน `Net.Server.RegisterEvent` หรือ `RegisterFunction` แล้ว client จะส่ง ProximityPrompt หรือ model ที่ผู้เล่นแตะมาได้ โดยไม่ต้องสร้าง RemoteEvent เอง ต้องมี `validate` ด้วยเสมอ
- **ของเดิมไม่เปลี่ยน:** endpoint ที่ไม่ได้เปิดยังปฏิเสธ Instance เหมือนเดิม และ CFrame, Color3 ฯลฯ ยังส่งจาก client ไม่ได้
- **ต้องเช็กเอง:** ของที่ server เพิ่งลบอาจยังส่งมาถึง ให้เช็กใน `handler` ว่ายังอยู่ใน `workspace`
- **ยังไม่ได้ทดสอบ:** `install_gaxia` กับชุดใหม่นี้ใน Studio

**อัปเดต:** อัปเดต plugin ใน Claude แล้วเปิด session ใหม่ plugin ใน Studio, add-on ของ Blender และตัวกลางเปลี่ยนแค่เลขรุ่น เกมที่มี Gaxia อยู่แล้วยังใช้ของเดิม จนกว่าจะสั่ง `install_gaxia` แบบ force

### v8.15.1 — เงินไม่หายเมื่อกระเป๋าเต็ม

Gaxia Packages ที่มาพร้อมกันอัปเป็นรุ่นล่าสุด (`1.0.0+349196a`):

- **โอนเงินเข้ากระเป๋าที่เต็ม:** `Economy.Transfer` คืน `false` และไม่หักเงินใคร จากเดิมที่หักผู้โอนแล้วส่วนเกินหายไป
- **ปล้นฐาน:** `Raid.Resolve` ปล้นได้ไม่เกินที่ผู้โจมตีถือเพิ่มได้
- **ข้อเสนอเทรด:** `Trade.RemoveItem` และ `RemoveCurrency` ไม่รับจำนวนต่ำกว่า 1 จากเดิมที่ค่าติดลบทำให้ข้อเสนอเพิ่มขึ้น
- **ยังไม่ได้ทดสอบ:** `install_gaxia` กับชุดใหม่นี้ใน Studio

**อัปเดต:** อัปเดต plugin ใน Claude แล้วเปิด session ใหม่ plugin ใน Studio, add-on ของ Blender และตัวกลางเปลี่ยนแค่เลขรุ่น เกมที่มี Gaxia อยู่แล้วยังใช้ของเดิม จนกว่าจะสั่ง `install_gaxia` แบบ force

### v8.15.0 — ข้อความไทยไม่เพี้ยน และ skill ใหม่สำหรับ UI กับภาพหน้าร้าน

- **ตัวอักษรไทยและอีโมจิไม่เพี้ยนแล้ว:** ข้อความยาวที่ถูกตัดกลางตัวอักษรระหว่างส่งไปมากับ Studio เคยกลายเป็น `�` ตอนนี้ server ต่อข้อมูลให้ครบก่อนแปลงเป็นข้อความ (#237)
- **skill ใหม่ `ui-polish`:** เก็บงาน UI ที่สร้างเสร็จแล้ว ตัดส่วนเกิน ลบร่องรอยที่ดูเหมือน AI ทำ ตรวจการใช้งาน แล้วแต่งรายละเอียดกับการเคลื่อนไหว ตัวช่วย `roblox-ui` โหลดให้เอง (#238)
- **skill ใหม่ `game-thumbnails`:** ทำชุดไอคอนและ thumbnail ของเกมตามสเปกและกฎของ Roblox (#238)
- **ของจริงในเกมต้องทำใน Blender:** ของที่ผู้เล่นถือ ใส่ หรือได้เป็นรางวัล จะไม่ใช้ Part ต่อกันแทน ถ้า Blender ไม่ได้เปิด Claude ใช้ Blender เบื้องหลังหรือเปิดเองก่อนถามคุณ (#236)
- **บทเรียนใหม่ใน `roblox-dev`:** รวมบทเรียนที่ค้างไว้ตั้งแต่ตุลาคมถึงธันวาคม พร้อมคู่มือตอบ Content Ratings Questionnaire และคู่มือจำลองเกมด้วย Lune (#236)
- **ตัวตรวจสคริปต์:** อ่านสตริงแบบ backtick ที่มี `\z` หรือขึ้นบรรทัดใหม่ได้ถูกต้อง (#133)
- **ยังไม่ได้ทดสอบ:** skill ใหม่กับงานจริงใน Studio

**อัปเดต:** อัปเดต plugin ใน Claude แล้วเปิด session ใหม่ plugin ใน Studio, add-on ของ Blender และตัวกลางเปลี่ยนแค่เลขรุ่น

### v8.14.1 — แชตในแอป Claude และ Codex นำเข้าโมเดลแบบมีสีได้

- **ปัญหาเดิม:** แชตในแอป Claude (ที่ไม่ใช่ Code tab) และ Codex เปิด server โดยไม่ส่ง Open Cloud key ที่ตั้งไว้ใน Windows มาให้ `asset import` จึงเอาเข้ามาได้แค่รูปทรงสีเทา และบอกว่าเครื่องไม่มี key (#235)
- **ตอนนี้:** บน Windows ถ้า server ไม่ได้รับตัวแปร `ROBLOX_OPEN_CLOUD_*` มาเลย จะอ่านจากตัวแปรผู้ใช้ของ Windows เอง แชตในแอปและ Codex จึงใช้ `asset upload`, `animation publish` และ `monetize` ได้ด้วย
- **ปิดได้:** ตั้ง `ROBLOX_OPEN_CLOUD_API_KEY` เป็นค่าว่างใน config ของ server
- **session บน cloud เหมือนเดิม:** ใช้ key ได้แค่ตอน `asset import`
- **ข้อความเตือน:** บอกว่าต้องตั้ง key ที่ไหน และถ้านำเข้าโดยไม่มี key จะบอกว่าโมเดลเข้ามาแค่ส่วนไหน
- **ยังไม่ได้ทดสอบ:** แชตจริงในแอป และการอัปโหลดขึ้น Roblox จริงด้วยวิธีนี้

**อัปเดต:** อัปเดต plugin ใน Claude แล้วเปิดแอป Claude ใหม่ plugin ใน Studio, add-on ของ Blender และตัวกลางเปลี่ยนแค่เลขรุ่น

### v8.14.0 — ข้อความกิลด์ผ่านตัวกรอง และไข่ทำตามกฎของสุ่มของ Roblox

- **Gaxia Packages `1.0.0+d35c25a`** (#233) ที่ `install_gaxia` ติดตั้ง
- **กิลด์:** ชื่อ, tag และคำอธิบายผ่านตัวกรองข้อความของ Roblox แล้ว รวมถึงกิลด์ที่เซฟไว้ก่อนหน้านี้ `Guild.Create` ปฏิเสธชื่อหรือ tag ที่ตัวกรองแก้ ระหว่างที่ตัวกรองไม่ตอบจะแสดง `###` โดยไม่แก้ชื่อที่เซฟไว้ ผู้เล่นสร้างกิลด์และแก้คำอธิบายได้อย่างละครั้งต่อ 60 วินาที
- **ไข่สัตว์เลี้ยง:** `Pet.BuyEgg` ถาม `PolicyService` ก่อนตัดเงิน ผู้เล่นที่ Roblox ไม่ให้ซื้อของสุ่มจะซื้อไม่ได้และไม่เสียเงิน หน้าต่างสัตว์เลี้ยงแสดงโอกาสของทุกตัวก่อนซื้อ
- **ต้องทำในเกม:** ไข่ทุกใบนับเป็นของสุ่มแบบจ่ายเงินเป็นค่าเริ่มต้น เกมที่ Robux ซื้อเงินของไข่ไม่ได้เลยให้ตั้ง `EConfig.Set("Pets.PaidEggs", false)` ส่วนไข่ที่วางในแมพต้องมีป้ายบอกโอกาส (`Pet.GetOddsText`) ดูคู่มือ pets ขั้นที่ 3
- **กล่องสุ่มของเกมเอง:** ฟังก์ชันใหม่ใน `Loot` คือ `CanBuyPaidRandom`, `GetOdds`, `DescribeOdds` และ `IsPaidRandomBlocked`
- **จำนวนที่ผิดปกติ:** `Inventory.Remove` ไม่รับจำนวนติดลบหรือ NaN, เทรดที่ทำให้ของหรือเงินเกินเพดานถูกปฏิเสธก่อนย้ายของ (เดิมส่วนเกินหาย), `Level.AddXP` ไม่รับ NaN หรือค่าอนันต์ และโล่จาก `Raid` ไม่ทับโล่ที่ยาวกว่า
- **คู่มือต่อสู้:** ดาเมจของดาบและซอมบี้ลงตอนอาวุธถึงเป้า
- **ยังไม่ได้ทดสอบ:** การติดตั้งชุดนี้ใน Studio และตัวกรองข้อความกับ `PolicyService` ในเกมที่ publish แล้ว

**อัปเดต:** อัปเดต plugin ใน Claude เกมที่มี Gaxia อยู่แล้วต้องสั่ง `install_gaxia` ด้วย `force: true` (การแก้ไขในโฟลเดอร์ Gaxia จะหาย) plugin ใน Studio, add-on ของ Blender และตัวกลางเปลี่ยนแค่เลขรุ่น

### v8.13.0 — Claude บนเว็บรันคำสั่งบนคอมได้ เมื่อเจ้าของเครื่องเปิดให้

- **tool ใหม่ `shell` ผ่านตัวกลาง (companion):** Claude บน claude.ai รัน PowerShell บนคอมที่จับคู่ไว้ได้ คำสั่งที่ใช้เวลานานรันต่อได้ถึง 60 นาที แล้วกลับมาดูผลหรือสั่งหยุดทีหลังได้ แม้จาก session อื่นของบัญชีเดียวกัน
- **ปิดไว้ตั้งแต่แรก:** เปิดได้ด้วย `allow-shell` ที่คนหน้าเครื่องต้องรันเองและพิมพ์ yes เท่านั้น cloud เปิดเองไม่ได้ ถ้าจับคู่ใหม่ต้องเปิดใหม่
- **ก่อนเปิดต้องรู้:** Claude จะทำได้ทุกอย่างที่คุณทำได้บนเครื่องนั้น โดยไม่ถามก่อนแต่ละคำสั่ง รวมถึงอ่านและลบไฟล์ และอ่านรหัสหรือ key ที่บัญชี Windows ของคุณอ่านได้ ใครเข้าบัญชีหรือเซิร์ฟเวอร์ cloud ได้ก็ทำได้เหมือนกัน และหน้าเว็บที่ Claude อ่านอาจหลอกให้รันคำสั่งอันตราย ถ้าไม่จำเป็นให้ปิดไว้
- **ปิดได้ทันที:** `deny-shell`, Disconnect ใน Studio หรือถอนเครื่องบนเว็บ จะหยุดคำสั่งที่รันอยู่พร้อมโปรแกรมที่มันเปิด และลบผลลัพธ์ที่เก็บไว้ ถ้าตัวกลางติดต่อ cloud ไม่ได้ 2 นาที คำสั่งก็หยุดเช่นกัน โปรแกรมที่ได้สิทธิ์ผู้ดูแล งานตั้งเวลาของ Windows และงานที่ส่งต่อให้โปรแกรมที่เปิดอยู่แล้วจะไม่ถูกหยุด
- **บันทึกทุกคำสั่ง:** อยู่บนเครื่องที่ `%LOCALAPPDATA%\Roblox-MCP\shell.log` ส่วน cloud บันทึกแค่ว่ามีการใช้ `shell` ไม่บันทึกตัวคำสั่ง
- **ไอแลนด์ใน Studio:** ถ้ากด Disconnect แล้วเครื่องบันทึกไม่ได้ แถว Cloud จะบอกว่ายังจับคู่อยู่และให้กดอีกครั้ง

**อัปเดต:** อัปเดต plugin ใน Claude แล้วติดตั้งตัวกลางซ้ำ รัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) และ reload plugin ใน Studio add-on ของ Blender เปลี่ยนแค่เลขรุ่น ถ้าอยากใช้ `shell` ให้เปิดใน PowerShell นอกแอป Claude:

```powershell
node "$env:USERPROFILE\.gaxia-rbx-tools\8.13.0\companion\install.mjs" allow-shell
```

### v8.12.2 — เขียนสคริปต์ยาวแล้วไม่วางผิดที่เมื่อเกมถูกแก้ระหว่างรอ

- **สคริปต์ยาว 200000 ตัวอักษรขึ้นไป** (#227): Studio ใช้เวลาเขียนข้อความยาวขนาดนี้ และอาจหยุดรอให้กดอนุญาต ระหว่างนั้นเกมอาจถูกแก้ `script write` ที่สร้างสคริปต์และ `script sync` ที่แทนที่สคริปต์จึงตรวจ path ซ้ำหลังเขียนข้อความเสร็จ ถ้ามีสคริปต์ชื่อเดียวกันโผล่มา หรือ path ถูกย้าย เปลี่ยนชื่อ หรือลบ จะแจ้งแทนการวางสคริปต์ผิดที่หรือซ้ำชื่อ สคริปต์ที่สั้นกว่านี้ทำงานเหมือนเดิม
- **skill เรื่องการโจมตี** (#228, #229): ดาเมจเกิดตอนกระสุนถึงเป้าหมายหรืออาวุธแตะตัว ไม่ใช่ตอนกดหรือตอนปล่อย มีตัวอย่างโค้ดฝั่ง server ใน `audio-vfx`

**อัปเดต:** อัปเดต plugin ใน Claude แล้วรัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) และ reload plugin ใน Studio add-on ของ Blender และตัวกลางเปลี่ยนแค่เลขรุ่น

### v8.12.1 — `asset import` เข้าเกมของกลุ่มได้แล้ว

- **เกมของกลุ่ม:** เดิม `asset import` อัปโหลดเป็น asset ของบัญชีที่ตั้งไว้ใน `ROBLOX_OPEN_CLOUD_CREATOR_ID` เกมของกลุ่มจึงโหลดไม่ได้ (`Requester does not have permission`) ตอนนี้ถ้าเกมที่เปิดอยู่เป็นของกลุ่ม asset จะเป็นของกลุ่มนั้น ทั้งจาก session บนเครื่องและจาก claude.ai ผ่านตัวกลาง key ต้องมีสิทธิ์สร้าง asset ในกลุ่ม เกมส่วนตัวใช้บัญชีที่ตั้งไว้เหมือนเดิม
- **ไม่มี asset ค้าง:** ถ้า Studio ไม่ตอบ หรือ plugin เก่าจนบอกเจ้าของเกมไม่ได้ จะไม่อัปโหลดเลย
- **skill `audio-vfx`:** เอฟเฟกต์ตอนโดนยิงเล่นที่ตัวเป้าหมายและตามเป้าหมายที่เคลื่อนที่ (#223)

**อัปเดต:** อัปเดต plugin ใน Claude แล้วติดตั้งตัวกลางซ้ำ plugin ใน Studio และ add-on ของ Blender เปลี่ยนแค่เลขรุ่น

### v8.12.0 — free trial ของ game pass ไม่นับเป็นการซื้อ และ ragdoll ใช้กับตัวละครรุ่นใหม่ได้

- **Gaxia Packages `1.0.0+63f1a7c`** (#222) ที่ `install_gaxia` ติดตั้ง
- **Free trial ของ game pass:** เดิมการเริ่ม trial ยิง `OnGamePassPurchased` เกมที่ให้ของถาวรตรงนั้นจึงแจกฟรี ตอนนี้ยิงเฉพาะการซื้อจริง มี signal ใหม่ `OnGamePassTrialStarted` และฟังก์ชันใหม่ `HasPurchasedGamePass` เกมที่ขาย pass แบบมี free trial ต้องเชื่อม signal ใหม่ ไม่อย่างนั้นสิทธิ์ของ trial จะเริ่มตอนเข้าเกมรอบถัดไป ร้านค้าที่ตั้ง `gamePassReq` ยังเปิดให้คนที่ใช้ trial เหมือนเดิม
- **Ragdoll:** ใช้กับตัวละคร Avatar Joint Upgrade (`AnimationConstraint`) ได้แล้ว เดิม `Enable` ตอบ `true` แต่ตัวละครไม่ล้ม Roblox จะบังคับ joint แบบใหม่กับเกม R15 ทุกเกมในวันที่ 2027-02-18

**อัปเดต:** อัปเดต plugin ใน Claude เกมที่มี Gaxia อยู่แล้วต้องสั่ง `install_gaxia` ด้วย `force: true` (การแก้ไขในโฟลเดอร์ Gaxia จะหาย) plugin ใน Studio, add-on ของ Blender และตัวกลางเปลี่ยนแค่เลขรุ่น

### v8.11.0 — Claude บนเว็บส่งโมเดลจาก Blender เข้า Studio ได้

- **Blender → Studio จาก claude.ai:** `blender_export export` กับ `asset import` ใช้ผ่านตัวกลาง (companion) ได้แล้ว โดยตั้งแค่ชื่อโมเดล เช่น `chest` ทั้งสองคำสั่ง ตัวกลางเลือกที่เก็บไฟล์เอง cloud จึงอ่านหรือเขียนไฟล์อื่นในเครื่องผ่านทางนี้ไม่ได้ และไม่เห็น path ของเครื่อง ใช้ได้เฉพาะ `.glb` และทุก session ใช้ชื่อร่วมกัน export ชื่อซ้ำจะแทนที่โมเดลเดิม
- **อัปโหลดเข้าบัญชี Roblox ของคุณ:** import ใช้ `ROBLOX_OPEN_CLOUD_API_KEY` และ `ROBLOX_OPEN_CLOUD_CREATOR_ID` ใน environment ของผู้ใช้ Windows ที่ตัวกลางได้ตอนเริ่มทำงาน key อยู่บนเครื่องเท่านั้น และจาก cloud ใช้ได้กับ import นี้อย่างเดียว ถ้าไม่มี key จะเข้ามาแค่บางส่วนของโมเดล ไม่มีสี และผลลัพธ์จะบอก
- **key ที่วางมาผิด:** key ที่มีช่องว่างหรือขึ้นบรรทัดอยู่ข้างในถูกปฏิเสธก่อนส่ง และไม่ถูกแสดงใน error

**อัปเดต:** อัปเดต plugin ใน Claude แล้วติดตั้งตัวกลางซ้ำ ถ้าตัวกลางยังเก่า สองคำสั่งนี้จะตอบ `COMPANION_OUTDATED` ส่วน plugin ใน Studio และ add-on ของ Blender ทำงานเหมือนเดิม เปลี่ยนแค่เลขรุ่น

### v8.10.0 — ใช้ Blender จาก Claude บนเว็บได้ และไม่ต้องเปิดหน้าต่าง Blender เอง

- **Blender ผ่านตัวกลาง (companion):** Claude บน claude.ai ใช้เครื่องมือ Blender บนคอมผ่านตัวกลางได้แล้ว ยกเว้น `blender_python` กับคำสั่งที่อ่านหรือเขียนไฟล์บนเครื่อง (save, texture, reference, export) ส่วนหลาย session บนเครื่องใช้ Blender ตัวเดียวกันได้พร้อมกัน คำสั่งทำทีละอันตามลำดับ
- **Blender แบบไม่มีหน้าต่าง:** ถ้าติดตั้ง Blender ไว้แต่ไม่ได้เปิด คำสั่งแรกจะเปิดให้เองเบื้องหลัง ฉากถูกบันทึกหลังทุกคำสั่งที่แก้ และเปิดกลับมาในครั้งถัดไปแม้ Blender จะค้างหรือปิดไป คำสั่งที่ล้มกลางทางถูกย้อนกลับให้ เมื่อเปิดหน้าต่าง Blender เอง คำสั่งถัดไปจะไปทำในหน้าต่างนั้น ปิดความสามารถนี้ด้วย `BLENDER_HEADLESS=off`
- **`blender_view render`:** ดูได้ถึง 4 มุมในคำสั่งเดียว (`views`) และดูท่าที่เฟรมใดก็ได้ (`frame`) ส่วน `dummy` วางหุ่น R15 สูง 5 stud ข้างโมเดลไว้เทียบขนาด การเรนเดอร์ไม่รัน File Output ใน compositor ของไฟล์ที่เปิดอยู่ และภาพไม่มีที่อยู่ไฟล์ติดไป
- **`blender_export check`:** ตรวจเพิ่มเรื่องกระดูกเกิน 4 ชิ้นต่อจุด จุดที่ไม่มีน้ำหนัก สเกลของ armature, UV นอกช่วง 0-1 และ texture ที่ไฟล์หาย
- **undo:** `blender_scene undo` หรือ Ctrl+Z หนึ่งครั้งย้อนหนึ่งคำสั่งพอดี add-on รุ่นก่อนหน้า (ถึง 8.9) ทำให้ Blender 5.2 ปิดตัวเองได้ตอนกด Ctrl+Z

**อัปเดตตามลำดับนี้:** อัปเดต plugin ใน Claude ทุกตัวบนเครื่องแล้วเปิด session ใหม่ก่อน จากนั้นค่อยติดตั้งตัวกลางซ้ำ เพราะระหว่างที่ตัวกลางรุ่นนี้รันอยู่ plugin บนเครื่องที่เก่ากว่า 8.10 จะใช้เครื่องมือ Blender ไม่ได้ ติดตั้ง add-on ของ Blender ใหม่ด้วย แล้วรัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) และ reload plugin ใน Studio

### v8.9.0 — Gaxia Packages เอา `Maid`, `Janitor` และ `ComponentLegacy` ออก

- **Gaxia Packages `1.0.0+b89ddb2`** (#218): เอา `Gaxia.Maid`, `Gaxia.Janitor` และ `Gaxia.ComponentLegacy` ที่เลิกใช้แล้วออก สกิล scripting แนะนำ `Trove` อย่างเดียว

**เกมที่ใช้ 3 ตัวนี้จะพังเมื่อเปลี่ยนมาใช้ Gaxia ชุดนี้** ก่อนอัปเดตให้ค้นคำว่า `Maid`, `Janitor` และ `ComponentLegacy` ในโค้ดเกม แล้วเปลี่ยนการเก็บกวาดไปใช้ `Gaxia.Trove`

place ที่ติดตั้ง Gaxia ชุดเก่าจะแจ้ง `GAXIA_PRESENT`: ใช้ `script install_gaxia` กับ `force: true` เมื่อเจ้าของเกมยอม (ไฟล์ที่เคยแก้ในโฟลเดอร์ Gaxia จะหาย) เซิร์ฟเวอร์และ client ต้องใช้ Gaxia ชุดเดียวกัน จึงต้อง publish ทุก place ที่ teleport หากันพร้อมกัน หลังอัปเดตให้รัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) แล้ว reload plugin ใน Studio

### v8.8.0 — Gaxia Packages ชุดใหม่ (กล้องมุมบน, การแตะ, วางอาคาร, Jecs) และปุ่มกดในเทสต์ที่มองเห็นได้

- **Gaxia Packages `1.0.0+e218eb1`** (#215):
  - package ใหม่ `Pointer`: แตะ ลาก ซูม (ล้อเมาส์และ pinch) และ hover โดยไม่นับการกดที่ UI รับไปแล้ว
  - `Gaxia.Camera` มีกล้องมุมคงที่ (`StartRig`/`StopRig`) เลื่อนและซูมจาก Pointer กำหนดขอบเขตและความกว้างที่มองเห็นได้
  - `Placement` มีพื้นที่แบบตั้งชื่อ (หมุนและแบ่งโซนได้) `Move` ที่คง id เดิม และ `Ghost` ฝั่ง client พร้อม playbook ใหม่ `top-down-camera-and-building`
  - package ใหม่ `Jecs`: ระบบ ECS (jecs v1.0.15)
  - `Gaxia.Input` ทำงานบน Input Action System โดย API เดิมไม่เปลี่ยน
- **`playtest input` แสดงบนจอเกม:** เห็นปุ่มที่กด วงเคอร์เซอร์ และจุดที่คลิก และเล็ง GUI ด้วยชื่อหรือ path (`gui`) พิมพ์ข้อความ (`type_text`) กับหมุนล้อเมาส์ (`scroll`) ได้ (#214)
- **สคริปต์ยาวตั้งแต่ 200,000 ตัวอักษร:** `script write` และ `script sync` สร้างได้แล้ว เดิม Studio ปฏิเสธ (#216)
- **สกิล animation:** ทำคลิป R6 เป็นโค้ดใน Blender แบบไม่เปิดหน้าต่าง แล้วได้ `.rbxmx` สำหรับโปรเจกต์ Rojo (#217)

เกมที่ใช้ Gaxia ชุดเก่าควรรู้ก่อนเปลี่ยน:

- `Input`: action ที่ผูกหลายปุ่มส่ง `"Begin"`/`"End"` คู่เดียว แทนหนึ่งคู่ต่อปุ่ม
- `Placement`: `CanPlace`/`Place` ปฏิเสธของที่ไม่เคยผ่าน `DefineObject` (`"unknown object"`), เหตุผล `"no plot assigned"` เปลี่ยนเป็น `"no area"` และ `OnRemove` มี argument ที่สาม

place ที่ติดตั้ง Gaxia ชุดเก่าจะแจ้ง `GAXIA_PRESENT`: ใช้ `script install_gaxia` กับ `force: true` เมื่อเจ้าของเกมยอม (ไฟล์ที่เคยแก้ในโฟลเดอร์ Gaxia จะหาย) เซิร์ฟเวอร์และ client ต้องใช้ Gaxia ชุดเดียวกัน จึงต้อง publish ทุก place ที่ teleport หากันพร้อมกัน หลังอัปเดตให้รัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) แล้ว reload plugin ใน Studio

### v8.7.0 — ตัวกลางบนคอม: สั่ง Studio จาก Claude บนเว็บได้โดยไม่ต้องเปิด Claude ที่เครื่อง

- **ตัวกลาง (companion):** โปรแกรมเล็ก ๆ ที่รันบนคอมตอนเข้า Windows จับคู่กับ `https://rbx.gaxia-studio.com` ครั้งเดียว แล้ว Claude บน claude.ai (connector "Gaxia RBX Tools (cloud)") สั่ง Studio บนเครื่องผ่านมันได้ โดยไม่ต้องเปิด session Claude ที่เครื่อง ติดตั้งด้วย `node <โฟลเดอร์ plugin>\companion\install.mjs install` ใน PowerShell ที่เปิดจาก Start menu (ไม่ใช่ Terminal ในแอป Claude) และถอนด้วย `uninstall` ขั้นนี้ยังไม่ให้ cloud แตะไฟล์บนคอม ใช้ Blender หรือแก้ `monetize` (#199, #212)
- **ไอแลนด์ลอยในหน้าตา Gaxia Crew:** แผงของปลั๊กอินเปลี่ยนเป็นไอแลนด์ลอยบน viewport แสดงทั้งเซิร์ฟเวอร์ในเครื่องและ Cloud พร้อมกัน และพับ session ที่ไม่ได้เชื่อมไว้ แถว **Cloud** จับคู่ผ่านตัวกลาง: กด Connect แล้ว Get a pairing code ส่วนการจับคู่ปลั๊กอินกับ cloud ตรง ๆ ที่ทำไว้ก่อนหน้ายังใช้ได้ แต่สร้างใหม่ไม่ได้แล้ว (#199)
- **session จาก cloud ทำงานร่วมกับ session บนเครื่อง:** session บนเครื่องมาก่อนเสมอ ส่วน session จาก cloud เข้า Studio เองเฉพาะ place เดิม ตามไปหน้าต่างเดิมเมื่อ Studio reload ปลั๊กอิน และกด Disconnect ในแผงแล้วจะไม่กลับเข้ามาเอง (#199, #212)
- **ภาพจาก Studio ไม่ค้างแล้ว:** Studio ส่งข้อมูลได้ครั้งละไม่เกิน 1 MB ปลั๊กอินจึงย่อ screenshot ให้พอดีเอง และผลลัพธ์อื่นที่ใหญ่เกินจะได้ `RESULT_TOO_LARGE` ทันที แทนการรอจนหมดเวลา (#199)

หลังอัปเดตให้รัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) แล้ว reload plugin ใน Studio ถ้าติดตั้งตัวกลางไว้ ให้รันคำสั่งติดตั้งซ้ำเพื่อให้ได้รุ่นใหม่ ระหว่างที่ session บนเครื่องยังใช้เซิร์ฟเวอร์รุ่นเก่า ไอแลนด์จะบอกว่าเข้าถึงตัวกลางไม่ได้ จนกว่า session เหล่านั้นจะเปิดใหม่

### v8.6.0 — Gaxia Packages ชุดใหม่: package Round

- **Gaxia Packages `1.0.0+7cde707`:** เพิ่ม package `Round` (`GaxiaServer.Round` และ `Gaxia.Round`) สำหรับเกมที่เล่นเป็นรอบหรือเป็น wave: แต่ละรอบมีช่วงต่อกันพร้อมเวลา, วนนับ wave ได้, เซิร์ฟเวอร์เดียวรันได้หลายรอบพร้อมกันโดยแต่ละรอบมีนาฬิกาของตัวเอง และ client อ่านสถานะกับเวลาที่เหลือได้ พร้อม playbook ใหม่ `waves-per-plot` (เวฟแยกตาม plot ของผู้เล่น) และ `rounds-and-teams` ที่เขียนใหม่ให้ใช้ Round; ลบ anti-cheat detector `RemoteRate` ที่ไม่ได้ใช้ออก เพราะ `Net` จำกัดความถี่ของ remote ทุกตัวอยู่แล้ว (#210)

place ที่ติดตั้ง Gaxia ชุดเก่าจะแจ้ง `GAXIA_PRESENT`: ใช้ `script install_gaxia` กับ `force: true` เมื่อเจ้าของเกมยอม (ไฟล์ที่เคยแก้ในโฟลเดอร์ Gaxia จะหาย) เซิร์ฟเวอร์และ client ต้องใช้ Gaxia ชุดเดียวกัน จึงต้อง publish ทุก place ที่ teleport หากันพร้อมกัน หลังอัปเดตให้รัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) แล้ว reload plugin ใน Studio

### v8.5.0 — Gaxia Packages ชุดใหม่ และชุดสร้างสัตว์ Soft Facet

- **Gaxia Packages `1.0.0+5545fd1`:** แก้ระบบจับคู่และคำเชิญปาร์ตี้: `PollMatch` ไม่จับปาร์ตี้เดียวเข้าสองแมตช์เมื่อหลายเซิร์ฟเวอร์ poll พร้อมกัน, คืนปาร์ตี้เข้าคิวเมื่อ `ReserveServer` ล้ม และจับเฉพาะปาร์ตี้ที่รอ place เดียวกัน; `Party.Unqueue` ไม่ชนกับการจับคู่ที่กำลังทำอยู่; เพิ่ม Net buffer codec (`Core.NetCodec`) ซึ่งเซิร์ฟเวอร์และ client ต้องใช้ชุดเดียวกัน (#208)
- **roblox-creatures:** ชุดสคริปต์ Blender สร้างสัตว์ Soft Facet จาก view sheet หกมุม พร้อมตัวอย่าง axolotl และ betta (#207)

place ที่ติดตั้ง Gaxia ชุดเก่าจะแจ้ง `GAXIA_PRESENT`: ใช้ `script install_gaxia` กับ `force: true` เมื่อเจ้าของเกมยอม (ไฟล์ที่เคยแก้ในโฟลเดอร์ Gaxia จะหาย) หลังอัปเดตให้รัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) แล้ว reload plugin ใน Studio

### v8.4.1 — แก้ Studio ต่อ server ในเครื่องไม่ติด

- **Studio plugin:** ต่อ server ในเครื่องผ่าน `localhost` แทน `127.0.0.1` เพราะ Roblox Studio รุ่นปัจจุบันปฏิเสธคำขอไปที่ IP ภายใน (`Request to private/reserved IP addresses is not allowed`) ทำให้ panel ขึ้น OFFLINE และ `studio list` ว่าง (#201)

หลังอัปเดตให้รัน `/gaxia-rbx-tools:setup` (หรือ `.\sync-plugin.ps1`) แล้ว reload plugin ใน Studio คำสั่งเชื่อมต่อยังคงเดิม

### v8.4.0 — ตรวจโมเดลเทียบเรฟใน Blender และ Roblox Studio

- เพิ่ม `roblox-visual-reviewer` ให้ตรวจภาพรวม สัดส่วน รูปทรง สีและแสง พื้นผิว และรายละเอียดจากภาพเรนเดอร์ Blender และภาพจริงใน Studio พร้อมจัดลำดับจุดที่ควรแก้และตรวจว่ารุ่นใหม่ยังรักษาจุดที่ผู้ใช้ชอบไว้ (#204)
- เพิ่ม 4 สกิล ได้แก่ `reference-design` สำหรับเตรียมภาพต้นแบบหลายมุม `reference-matching` สำหรับเทียบภาพ `model-baking` สำหรับเบกแสงและสีลงเมช และ `roblox-creatures` สำหรับงานสัตว์และตัวอย่างการปั้น
- Orchestrator แยกผู้ตรวจกับผู้สร้าง ตรวจซ้ำหลังนำเข้า Studio และจำกัดการแก้อัตโนมัติที่ได้รับอนุญาตไว้รวม 3 รอบต่อชุดงาน คำขอให้ตรวจอย่างเดียวจะจบที่รายงาน
- เพิ่มเครื่องมือเทียบภาพแบบออฟไลน์ ตรวจข้อมูลเมช และเตรียมพรีวิวสีใน Studio โหมด Edit

คำสั่งเชื่อมต่อ Studio และ Blender ยังคงเดิม

### v8.3.1 — คลิกใน Playtest ด้วย VirtualInput ไม่ยึดเมาส์ของผู้ใช้

- **skill `studio-tools`:** agent คลิก พิมพ์ และลากในเทสต์ผ่าน VirtualInput ใน `client_code` ของ `playtest run` คู่กับ `virtual_pointer: true` ที่วาดเคอร์เซอร์ให้เห็น ใช้ `playtest input` ซึ่งขยับเมาส์จริงของ Windows ได้เฉพาะเมื่อผู้ใช้ไม่อยู่ที่เครื่องหรือตกลงแล้ว แก้ข้อความเดิมที่ผิดว่า `client_code` ใช้ VirtualInput ไม่ได้ และเพิ่มสคริปต์ถ่ายภาพหน้าต่าง Studio ระหว่างรันเทสต์โดยไม่แตะเมาส์ (#202)

### v8.3.0 — script sync ที่ไม่ทับงานใน Studio และ breakpoint ระหว่าง playtest

- **Script sync ไม่ทับงานใน Studio:** `script sync` เทียบ 3 ทางระหว่างไฟล์ Studio และฐานใน git เขียนเฉพาะส่วนที่ไฟล์เปลี่ยน เก็บงานที่คนอื่นแก้ใน Studio ไว้ ถ้าแก้ชนกันจะแจ้ง `SYNC_CONFLICTS` และไม่เขียนอะไรเลย ส่วน `script sync_pull` ดึงงานจาก Studio กลับมาเป็นไฟล์บน branch `studio` (#184)
- **`playtest debug`:** ตั้ง breakpoint ระหว่าง playtest ได้ทั้งฝั่ง server และ client เก็บ stack, ตัวแปร, `watch` และค่าทีละบรรทัด แล้วรันต่อเองโดยไม่ต้องกด Resume (#187)
- **สกิลใหม่ `luau-code-search` และ `roblox-project-setup`:** ค้นโค้ด Luau ด้วยความหมาย และตั้งโปรเจกต์เกมให้ใช้ Rojo, git และ codegraph การค้นต้องตั้ง API key ในแต่ละเครื่องก่อน (#195, #196)
- **แก้ไข:** ตัวตรวจ Luau ใน Claude Code ไม่แจ้ง error ปลอมกับโค้ด `--!strict` ที่ถูกต้องแล้ว (#194) และสกิล Blender ระบุให้ใช้ Cycles เมื่อ render แบบไม่เปิดหน้าต่าง (#193)
- **ต้องอัปเดตคู่กัน:** server กับ Studio plugin คุยกันด้วยรูปแบบใหม่ หลังอัปเดตให้ติดตั้ง Studio plugin ใหม่แล้ว reload ทุกหน้าต่าง ถ้า plugin เก่าค้างอยู่ `script sync` จะหยุดและแจ้ง `PLUGIN_OUTDATED` โปรเจกต์ที่เคย sync อาจเจอ `no_base` หรือ `kept_studio` ในครั้งแรก

### v8.2.0 — กระดานกลางสำหรับหลาย session และ luau-lsp ในตัว

- **Agent board:** หลาย session ที่ทำงานใน repo เดียวกันจองไฟล์และฝากข้อความผ่านกระดานกลาง แทนการส่งข้อความปลุกกัน hook เตือนและหยุดหนึ่งครั้งเมื่อจะแก้ไฟล์หรือ push ชนกับที่ session อื่นจองไว้ ใช้ได้ทันทีหลังอัปเดตและเปิด session ใหม่ (#183)
- **luau-lsp 1.71.0 มากับ plugin:** Claude Code ตรวจไฟล์ `.luau`/`.lua` ให้หลังแก้ และ `script typecheck` บน Windows ใช้ได้โดยไม่ต้องติดตั้งเพิ่ม ถ้าเคยลง plugin `luau-lsp` แยกไว้ให้ถอนออก เพราะดูแลไฟล์ชนิดเดียวกัน บน macOS ตัวตรวจใน Claude Code ยังใช้ไม่ได้ (#191)

### v8.1.0 — เคอร์เซอร์และตัวแสดงปุ่มกดใน Studio Playtest

- แสดงตำแหน่งคลิกและปุ่มที่ Agent กดผ่าน Studio-native Virtual Input โดยไม่ขยับเคอร์เซอร์ Windows (#188)
- กฎใหม่ของ skill และ agent ที่ทำ UI และเกม: ออกแบบและทดสอบบนมือถือก่อนทั้งเกม, AnchorPoint กึ่งกลางทุก element, mockup เปิดเป็นหน้าเว็บจริง, stud เป็นสี่เหลี่ยมมุมมน และวาง UI ใน safe area (#182)

### v8.0.0 — เปลี่ยนชื่อเป็น gaxia-rbx-tools และ skill ใหม่ `pixel-fx`

<!-- rename-sweep: keep-start -->
- **ชื่อใหม่ทั้งหมด:** repo `Gaxia-XP/gaxia-rbx-tools` (เดิม `Gaxia-XP/Roblox-MCP`), plugin และ marketplace `gaxia-rbx-tools` (เดิม `roblox-mcp`) ชื่อ tool เป็น `mcp__plugin_gaxia-rbx-tools_roblox__*` / `mcp__plugin_gaxia-rbx-tools_blender__*` skill และ agent เป็น `gaxia-rbx-tools:<ชื่อ>` เช่น `/gaxia-rbx-tools:setup`
- **Studio plugin** ไฟล์ชื่อ `GaxiaRbxTools.lua` (เดิม `RobloxMCP.lua`) ปุ่ม toolbar แผง และ log ใน Output ขึ้นว่า **Gaxia RBX Tools** · **add-on ของ Blender** ไฟล์ชื่อ `GaxiaRbxTools_Blender.py` ชื่อในรายการ add-on คือ **Gaxia RBX Tools Blender Bridge**
- **ไม่เปลี่ยน:** โฟลเดอร์ `%LOCALAPPDATA%\Roblox-MCP` (token, refs, luau-lsp), env `ROBLOX_MCP_*` / `BLENDER_MCP_*`, port 8765/8766, ชื่อ server `roblox` / `blender`
- **อัปเดตจาก v7.22.0:** ต้องถอน `roblox-mcp@roblox-mcp` แล้วติดตั้ง `gaxia-rbx-tools@gaxia-rbx-tools` ใหม่ ติดตั้ง Studio plugin และ add-on ของ Blender ใหม่ และแก้ allow entry ใน project อื่นที่เขียนชื่อ tool เดิม ทำตามขั้นใน [SETUP.md](SETUP.md#ย้ายเครื่องที่เคยติดตั้ง-roblox-mcp-ก่อน-v800)
<!-- rename-sweep: keep-end -->
- **skill ใหม่ `gaxia-rbx-tools:pixel-fx` (#180):** เอาเอฟเฟกต์จาก [pixelfx](https://github.com/patch-gg/pixelfx) (MIT, 244 เอฟเฟกต์) มาเปลี่ยนสี render แล้วส่งออกให้ Roblox ใช้ได้ 2 แบบ:
  - **sprite sheet** บน `ImageLabel` แบบ Pixelated วางบน `BillboardGui` หรือใน GUI ได้
  - **flipbook** ของ `ParticleEmitter` สำหรับละอองและ burst
  - CLI `pixelfx-rbx` (`setup`, `find`, `preview`, `export`, `new`, `check`, `record`) ทำ sheet ไม่เกิน 1024 px ภาพคมไม่มีฝุ่นดำ บันทึก id ที่อัปโหลดกับขนาดที่ Roblox ส่งกลับมาลง manifest และส่ง texture ให้ `roblox-vfx-compose` ได้
  - โมดูล Luau `PixelSprite` และ `PixelFlipbook` สำหรับเล่นในเกม ทดสอบใน Studio แล้วครบ 4 ข้อ
  - ต้องมี Node 18+ และ git ครั้งแรกจะ clone pixelfx ตาม commit ที่ pin ไว้ลง `%LOCALAPPDATA%\Roblox-MCP\pixelfx\`

### v7.22.0 — `script sync`: ใส่โค้ดจากไฟล์ Rojo ลง Studio โดยไม่ต้องรัน `rojo serve`

- **`script sync` / `sync_status` / `sync_release` (#177):** agent เอาไฟล์จาก checkout ของโปรเจกต์ Rojo (`default.project.json` + `src/`) ใส่ลง Studio เองก่อนทดสอบ ไม่ต้องรัน `rojo serve`, ไม่ต้องใช้ปลั๊กอิน Rojo และไม่ต้องสลับ port (ต้องมีแค่ `rojo` CLI)
  - เทียบสคริปต์ตามเนื้อหา เปลี่ยนเฉพาะตัวที่ต่าง ไฟล์ model (`.rbxm`, `.model.json` ฯลฯ) และ `.meta.json` ถูกสร้างใหม่เมื่อไฟล์เปลี่ยน แต่ละครั้งเป็น undo ขั้นเดียว `dry_run` ดูก่อนได้
  - place ถือโค้ดของ checkout เดียวในแต่ละครั้ง: checkout อื่นจะได้ `SYNC_HELD` จนกว่าจะ `sync_release` หรือว่าง 30 นาที `sync_status` บอกว่าใน place เป็นโค้ด branch/commit ไหน และ `publish_ready` ก่อนเผยแพร่
  - project ที่ map แค่บางส่วนของ service จะไม่ลบของที่ Studio มีอยู่นอกนั้น
- **studio list แสดง placeId จริง (#173):** เดิมทุกหน้าต่างขึ้นเป็น 0
- **วัด union ตามตำแหน่ง geometry จริง (#174):** bounds, `build lint`, pathfinder และการแปลง mesh ไม่ผิดกับ union ที่ geometry อยู่ห่างจาก Position อีก ProximityPrompt ยังวัดจาก Position ตามที่ engine แสดง
- **อัปเดตจาก v7.21.0:** อัปเดต plugin roblox-mcp ใน Claude Code แล้ว**ต้องติดตั้ง Studio plugin ใหม่** (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) และ reload ทุกหน้าต่าง Studio ตอนที่ไม่มีคำสั่งรันอยู่ จากนั้นเริ่ม session ของ Claude Code ใหม่ add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน

### v7.21.0 — `script typecheck`, `script install_gaxia` และ `playtest walk` แบบเดินตามเส้นทางจริง

- **`script typecheck` (#171):** ตรวจ type ของทุกสคริปต์ใน place (หรือ `scope`/`paths`) ด้วย luau-lsp และ type ของ Roblox API โดย `require` ระหว่าง module ตามกันได้ คืน error พร้อม path และเลขบรรทัด
  - ไม่ดาวน์โหลดอะไรเอง ถ้ายังไม่ได้ติดตั้งจะตอบ `LUAU_LSP_MISSING` ให้ถามผู้ใช้ก่อน แล้วค่อยเรียกด้วย `install: true` (luau-lsp 1.70.0 ตรวจ SHA-256 ที่ pin ไว้)
  - instance ที่เข้าถึงผ่าน `game`, `workspace`, `script` เป็น `any` (ข้อจำกัดของ luau-lsp) ต้องประกาศ type ในโค้ด เช่น `:: Humanoid` ถึงจะถูกตรวจ
- **`script install_gaxia` (#170):** ติดตั้ง Gaxia Packages ที่มากับ roblox-mcp ลงใน place (undo ได้ในขั้นเดียว) พร้อม skill ใหม่ `gaxia-packages` และ agent ใช้ Gaxia ในทุกเกม ชื่อโฟลเดอร์เปลี่ยนเป็น `__GaxPkgs` / `__GaxPkgs_Server` ถ้ามี Gaxia ตัวอื่นอยู่แล้วจะไม่แตะ จนกว่าจะสั่ง `force`
- **`playtest walk` เดินตามเส้นทางที่วางแผน (#169):** ขับตัวละครผู้เล่นจริงตามเส้นทางจาก `explore route` แล้วรายงานว่าไปถึง ตก ติด ตาย หรือหมดเวลา ตรงไหน รองรับปีน truss, ว่ายน้ำ, กด ProximityPrompt เปิดทาง และขี่แพลตฟอร์มเคลื่อนที่ แบบเดิมยังใช้ได้ด้วย `engine = "npc"`
- **อัปเดตจาก v7.20.0:** อัปเดต plugin roblox-mcp ใน Claude Code แล้ว**ต้องติดตั้ง Studio plugin ใหม่** (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) และ reload ทุกหน้าต่าง Studio ตอนที่ไม่มีคำสั่งรันอยู่ จากนั้นเริ่ม session ของ Claude Code ใหม่ add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน

### v7.20.0 — รวม skill Roblox จากภายนอกเข้า roblox-mcp

- **skill Assistant ของ Roblox Studio (#167):** ข้อเท็จจริงจาก skill ในตัว Studio Assistant 22 ตัว เขียนใหม่เป็นคำของเราเป็น reference ที่โหลดเมื่อจำเป็น (scripting: server authority, receipts, streaming, config/analytics, permissions/Open Cloud, unit tests, debugging, profiling, input actions; building: scene health; ui-design: device testing; studio-tools: virtual input, network simulator; asset-vetting: finding and importing; roblox-dev: UGC validation) ชื่อเครื่องมือแปลเป็นของ roblox-mcp แล้ว ข้าม generator 2 ตัวและ create-skill
- **skill MIT (#167):** roblox-dev ของ ivar-anon (strict typing, architecture, datastores, security, testing, performance, ui) และ game-trend-skills ของ malicaki (social scouting, game metrics, zero-budget launch, build brief) รวมเข้า scripting และ roblox-trends พร้อมเครดิต license อยู่ใน `THIRD_PARTY_NOTICES.md`
- **skill ใหม่ `roblox-vfx-compose` และ `roblox-vfx-art` (#167):** เอฟเฟกต์ระดับมืออาชีพ: การ์ดเริ่มต้นตามชนิดเอฟเฟกต์, เกณฑ์ตำแหน่งและจังหวะ, lint, พรีวิว 3D และตัวสร้าง texture ของเราเอง (ต้องมี Python + numpy, scipy, Pillow) พร้อมเครื่องมือถ่ายเอฟเฟกต์แบบสโลว์ใน Studio
- **Blender → animation (#167):** `blender-modeling/references/blender-to-roblox-animation.md` คีย์ rig แบบ part ใน Blender แล้วส่งเข้า `animation create` โดยไม่ต้อง import เอง
- **คู่มือ VFX แนวอนิเมะ (#167):** `audio-vfx/references/style-anime.md` เขียนใหม่ทั้งไฟล์เป็นคำของเรา texture id ของคนอื่นเหลือแค่ในตาราง preview-only
- **อัปเดตจาก v7.19.0:** อัปเดต plugin roblox-mcp ใน Claude Code เพื่อรับ skill ใหม่ โค้ด Studio plugin และ add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน (ติดตั้ง Studio plugin ใหม่ด้วย `/roblox-mcp:setup` หรือ `.\sync-plugin.ps1` เมื่อสะดวก)

### v7.19.0 — skill ใหม่ `ui-handbook`: ชุด UI ที่ใช้ได้กับทุกเกม

- **skill ใหม่ `ui-handbook` (#162):** ชุด UI กลางที่ไม่ผูกกับเกมไหน มีคู่มือภาคสนาม (ขนาดจอ, safe area, แถบบนของ Roblox, จุดอับบนมือถือ, บั๊กที่เจอบ่อยพร้อมวิธีแก้) และ component Luau ที่หยิบไปใช้ทีละตัวได้ (Theme, Panel, SafeArea, WindowStack, SideRail, CardGrid, Motion, Toast) พร้อม use case สำหรับเกมหลายแนว
- **`ui-handbook` (#163):**
  - Theme มีหน้าตาให้เลือก 3 แบบ (Cartoon, Clean, Neon) ขอบ ไล่สี และเงาทำจาก `UIStroke` / `UIGradient` / `UIShadow` ไม่ใช้ Frame ซ้อนหลอก ๆ (คู่มือใหม่ `guide/styling.md`)
  - ขอบ เงา และมุมโค้งย่อตามความสูงจอ (`Theme.pxScale`) บนมือถือจึงไม่หนาเทอะทะ
  - SideRail: วางช่องเงินซ้อนเหนือเมนูด้านซ้าย (`header`) บนมือถือจัดให้อยู่ระหว่างแถบบนกับ thumbstick เว้นระยะแนวตั้ง และแถวขวาไม่ทับปุ่มกระโดด
  - Toast บนจอเตี้ยไม่บังปุ่มซื้อในหน้าต่าง, CardGrid ปรับขนาดการ์ดได้หลังสร้าง (`setOptions`)
  - ผ่านการทดสอบด้วย agent ใหม่ที่ไม่มีบริบทมาก่อน 2 รอบ และเช็กใน Play บนจอ Phone_600x262, Galaxy A06 และ HD 1080
- **อัปเดตจาก v7.18.1:** อัปเดต plugin roblox-mcp ใน Claude Code เพื่อรับ skill ใหม่ แล้วติดตั้ง Studio plugin ใหม่ (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) เพื่อให้เลขเวอร์ชันตรงกับ server (โค้ด plugin และ add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน)

### v7.18.1 — panel ของ plugin ไม่โผล่ตอน playtest + กฎขอบขาว Soft Facet

- **Studio plugin (#153):** panel "Roblox MCP" และปุ่มบน toolbar แสดงเฉพาะใน Edit แล้ว ก่อนหน้านี้ทุก playtest มี panel ซ้ำโผล่ขึ้นมา (มักขึ้น "Not connected") และแถวใน panel นั้นจับคู่ session เข้ากับ studio ของ playtest ได้ ตัว plugin ใน playtest ยัง poll ต่อตามเดิม agent จึงยังเข้าถึง playtest ได้
- **`roblox-dev` (#159):** `soft-facet.md` มีหัวข้อ §0 ใหม่เป็นกฎของเจ้าของ: mesh Soft Facet ทุกชิ้นต้อง bake ขอบขาวเสมอ (ค่า bake, ค่าสำหรับทรงกลม, ลำดับ texture 512 → 1024 → แบ่งชิ้น เพราะ Roblox จำกัด texture ที่ 1024, แจ้งจำนวน texture ก่อนอัปโหลด)
- **บทเรียน `roblox-dev` (#158):** บทเรียนจากรอบแก้บั๊กมินิเกม (warp ที่ yield, timer ที่ไม่มีจุดจบ, ค่าที่มีหลายจุดเขียน ฯลฯ), เกร็ด Studio/MCP 4 ข้อใน `studio-gotchas.md` และ `references/offline-sim.md` ใหม่
- **อัปเดตจาก v7.18.0:** ติดตั้ง Studio plugin ใหม่ (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) แล้ว Reload plugin ในทุกหน้าต่าง Studio ส่วน add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน

### v7.18.0 — `explore route` บอกพิกัดของจุดกระโดดและจุดที่ขวาง + แก้การหาทางนอกคอร์ส

- **`explore route` (#139):**
  - ท่ากระโดด ท่าทิ้งตัวลง และจุดที่ขวางทาง (blocker) มี `from_at` / `to_at` (`{x, y, z}` ทศนิยม 1 ตำแหน่ง) จึงแยกชิ้นงานที่ชื่อซ้ำกันได้
  - จุดเริ่มที่เป็นชิ้นของคอร์สนับว่าเข้าคอร์สแล้ว ก่อนหน้านี้แผ่นที่วางบนพื้นนอกคอร์สได้เส้นทางวิ่งบนพื้นนั้นโดยไม่มีคำเตือนว่าออกนอกคอร์ส
  - เมื่อคอร์สมีจุดที่ไปต่อไม่ได้แล้ว การหาทางอ้อมนอกคอร์สได้เวลา 5 วินาที แทนเวลาที่เหลือทั้งหมด (คอร์สที่ไปไม่ถึงบน Baseplate ใหญ่เคยใช้เวลาเต็ม 30 วินาทีทุกครั้ง) ทางอ้อมที่ต้องค้นนานกว่า 5 วินาทีจึงไม่ถูกหาเจอ คำตอบจะเป็นไปไม่ถึงบนคอร์สและยังค้นทางนอกคอร์สไม่จบ (`stopped: "time"`)
  - จุดที่ขวางทางบอกช่องถัดไปที่ต้องแก้ ไม่ใช่พื้นที่อยู่ไกลกว่านั้น (เคยบอก Easy -> High กว้าง 21.5 stud ทั้งที่ช่องที่ต้องแก้คือ Easy -> Far กว้าง 9.5 stud เกินระยะที่กระโดดได้ 7.7)
  - โค้ดที่อ่านค่าจาก place ย้ายไปอยู่ใน `plugin/pathfinder/Place.luau` เรียก `Place.plan(req)` จากนอก plugin ได้
- **บทเรียนใน `roblox-dev` และ `mocking-up-game-ui` (#151):** สร้าง StyleSheet ใหญ่ด้วย ModuleScript builder, selector `#Name` มีผลทั้งเกม, กล่อง TextScaled ต้องสูง 1.22 เท่าของขนาดฟอนต์ใน mockup, วาดภาพปุ่มบนผืนที่เผื่อขอบแล้วครอปด้วย `ImageRect*`, round roll ที่ทุกจอเห็นตรงกัน, ลำดับคำสั่งและตัวเลข safe area ของ device simulator, `hash` ของเครื่องมือ `script` เป็น FNV-1a 32-bit และวิธีรัน builder ที่แก้แล้วโดยไม่ติดตัวกัน `remote_code`
- **อัปเดตจาก v7.17.0:** ต้องติดตั้ง Studio plugin ใหม่ (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) แล้ว Reload plugin ในทุกหน้าต่าง Studio ตอนที่ไม่มีคำสั่งกำลังรัน ส่วน add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน

### v7.17.0 — `build texture`: ปูลายกริดบนชิ้นงาน + skill ทำ mockup UI ก่อนสร้างจริง

- **`build texture` (#146):** action ใหม่ของ `build` ปูลายซ้ำบนทุกหน้าของชิ้นงานที่อยู่ใต้ `paths` นับเป็น undo ขั้นเดียว
  - ไม่ใส่ `image`: ใช้ลายกริดในตัว (เส้นขาวบาง ๆ ที่รอยต่อช่อง และเครื่องหมาย + ที่มุมช่อง บนพื้นโปร่งใส สีของชิ้นงานจึงยังเห็น) plugin วาดลายเองใน Studio เป็น**ตัวอย่าง** ไม่อัปโหลดและไม่ถูกเซฟลง place
  - `publish`: อัปโหลดลายนั้นเป็นรูปในนามเจ้าของ place แล้วใช้รูปที่อัปโหลด ไม่ต้องมีคีย์ Open Cloud และเจ้าของรูปตรงกับเจ้าของ place เสมอ (ถามผู้ใช้ก่อน)
  - `image`: ใช้รูปซ้ำลายอื่นที่ place โหลดได้
  - `layout`: `centered` (ช่องจัตุรัสขนาด `tile` stud เศษเท่ากันทั้งสองปลายของหน้า) หรือ `fit` (ช่องเต็มจากขอบถึงขอบ เส้นอยู่ที่ขอบบล็อก)
  - Texture ที่ชื่อ `name` ถูกแทนที่เมื่อสั่งซ้ำ และ `remove` ลบออก ชิ้นใส ทรงกลม ทรงกระบอก และหน้าที่เล็กกว่า 1.2 stud ถูกข้ามและนับในผลลัพธ์ จำกัด 6,000 Texture ต่อครั้ง
  - ชิ้นงานที่เกมสร้างตอนเล่นยังต้องให้สคริปต์ของเกมใส่ Texture เอง เครื่องมือเข้าถึงเฉพาะชิ้นที่มีอยู่ใน Edit
- **skill ใหม่ `mocking-up-game-ui` (#142):** ก่อนสร้างหน้าตา UI ใหม่หรือแต่ง UI ทั้งชุด ให้ทำ mockup HTML 2–3 แบบของ HUD จริง เรนเดอร์เป็น PNG ทับภาพเกมจริงด้วย headless Chrome ตรวจภาพเองก่อนส่ง แล้วให้ผู้ใช้เลือก มีสคริปต์เรนเดอร์ ตารางว่า Roblox สร้างเอฟเฟกต์ไหนได้เองและอันไหนต้องอัปโหลดรูป และตัวอย่างตั้งต้น ชี้มาจาก `roblox-dev` (งาน UI) และ `ui-design` ข้อ 1
- **บทเรียนใน `roblox-dev` (#143):** ดูตัวอย่าง texture ด้วย EditableImage ก่อนอัปโหลด, `Texture.OffsetStudsU/V` เลื่อนลายสวนทางกับค่า offset พร้อมสูตรจัดลายกึ่งกลาง, `region` ของ `view screenshot` เป็นพิกัดจอ, และขั้นตรวจเจ้าของ place กับบัญชีที่ `asset upload` ใช้ก่อนอัปโหลดทุกครั้ง
- **อัปเดตจาก v7.16.3:** ต้องติดตั้ง Studio plugin ใหม่ (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) แล้ว Reload plugin ในทุกหน้าต่าง Studio ตอนที่ไม่มีคำสั่งกำลังรัน ส่วน add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน

### v7.16.3 — agent ที่เหลือเปิดไฟล์อ้างอิงของ skill ได้

- **`roblox-designer`, `roblox-animator`, `roblox-ui`, `roblox-scripter` ได้เครื่องมือ `Read` (#147):** skill ที่ agent เหล่านี้โหลดมาชี้ไปที่ไฟล์ของตัวเอง เช่น คู่มือสไตล์ และ `references/performance.md` แต่ agent ไม่มี `Read` จึงเปิดไฟล์ไม่ได้ รุ่นนี้เพิ่ม `Read` ในรายการเครื่องมือ แบบเดียวกับ `roblox-fx` ใน v7.16.2
- **เนื้อหา agent (#147):** เพิ่มหนึ่งประโยคต่อตัว บอกให้เปิดไฟล์ที่ skill ชี้ไป ใต้ base directory ของ skill นั้น
- **`roblox-tester` ไม่เปลี่ยน:** skill เดียวของมันไม่มีไฟล์ประกอบ
- **อัปเดตจาก v7.16.2:** เปลี่ยนเฉพาะไฟล์ agent กับเลขเวอร์ชัน ไม่ต้องติดตั้ง Studio plugin หรือ add-on ของ Blender ใหม่

### v7.16.2 — agent `roblox-fx` เปิดไฟล์อ้างอิงของ skill ได้

- **`roblox-fx` ได้เครื่องมือ `Read` (#144):** skill `audio-vfx` ชี้ไปที่ `references/style-pixel.md` และ `references/style-anime.md` แต่ agent ตัวนี้ไม่มี `Read` จึงเปิดไฟล์ไม่ได้ รุ่นนี้เพิ่ม `Read` ในรายการเครื่องมือ แบบเดียวกับ `roblox-builder`
- **ขั้น Cue sheet (#144):** บอกให้เปิดไฟล์สไตล์ที่ตรงกับงานก่อน เมื่อเป็นเกมแนว pixel หรือ retro หรือเอฟเฟกต์ต่อสู้แนวอนิเมะ
- **อัปเดตจาก v7.16.1:** เปลี่ยนเฉพาะไฟล์ agent กับเลขเวอร์ชัน ไม่ต้องติดตั้ง Studio plugin หรือ add-on ของ Blender ใหม่

### v7.16.1 — skill `audio-vfx`: คู่มือเอฟเฟกต์ต่อสู้แนวอนิเมะ

- **ไฟล์ใหม่ `skills/audio-vfx/references/style-anime.md` (#140):** คู่มือ "Roblox VFX Design, Complete Edition" ของ lef สำหรับเอฟเฟกต์ปะทะ ฟัน ระเบิด ควันพื้น และออร่า
  - **เนื้อหา:** หน้าที่ของแต่ละชั้น ชั้นสีดำคู่กับชั้นสี ตาราง LightEmission × Brightness จังหวะสามช่วง สูตรสำเร็จ และการตรวจด้วยเฟรมหยุด
  - **ส่วนเสริมสำหรับเครื่องมือของ roblox-mcp:** ผลจากเอฟเฟกต์ทดสอบหนึ่งตัวใน Studio เช่น จับภาพด้วย `view screenshot` หยุดเฟรมด้วย slow motion และค่าแฟลชที่ไม่กลบตัวละคร
  - **ที่มาและสิทธิ์:** คัดลอกจาก repo ของผู้เขียนซึ่งไม่ได้ระบุ license ไฟล์นี้จึงไม่อยู่ใต้ MIT ของ repo และ texture id ในคู่มือเป็นของคนอื่น ใช้ศึกษาและดูตัวอย่างเท่านั้น
- **`audio-vfx` §1 (#140):** เพิ่มบรรทัดชี้ไปที่คู่มือนี้ ต่อจากสไตล์ pixel
- **อัปเดตจาก v7.16.0:** เปลี่ยนเฉพาะไฟล์ skill กับเลขเวอร์ชัน ไม่ต้องติดตั้ง Studio plugin หรือ add-on ของ Blender ใหม่

### v7.16.0 — `explore route`: วางแผนเส้นทางเดินและกระโดดจากค่าจริงของตัวละคร

- **`explore route` (#135):** ใน Edit mode ให้จุดหมาย (`goal`) แล้วได้เส้นทางเดิน กระโดด และทิ้งตัวลง จากจุดเริ่มถึงจุดหมาย คำนวณจาก WalkSpeed ความสูงกระโดด และแรงโน้มถ่วงจริงของตัวละคร ยังไม่ขยับตัวละคร เป็นการวางแผนอย่างเดียว
  - **บอกว่าท่าไหนยากแค่ไหน:** ทุกการกระโดดบอกระยะ ขีดจำกัดจริง และเปอร์เซ็นต์ที่ใช้ไป พร้อมท่าที่ยากที่สุดของเส้นทาง
  - **ไปไม่ถึงก็บอกเหตุผล:** ระบุช่องแรกที่ข้ามไม่ได้ ว่าไกลเกิน สูงเกิน มีของบัง หรือผ่าน kill part
  - **อยู่บนด่านก่อน:** ใช้พื้นของด่านก่อนเสมอ ออกนอกด่านเมื่อไม่มีทางอื่น และบอกว่าออกตรงไหน
  - **สิ่งที่ยังไม่ตัดสิน:** jump pad ของที่หายได้ และของที่ขยับ ถูกรายงานว่ายังไม่ได้นำมาคิด การปีน ว่ายน้ำ และการเดินตามเส้นทางจริงใน playtest ยังไม่มีในรุ่นนี้
- **อัปเดตจาก v7.15.0:** ต้องติดตั้ง Studio plugin ใหม่ (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) แล้ว Reload plugin ในทุกหน้าต่าง Studio ตอนที่ไม่มีคำสั่งกำลังรัน ส่วน add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน

### v7.15.0 — หลาย AI session ทำงานใน Studio เดียวกัน + panel แบบ Run Console

- **Shared Studio (#132):** Claude Code หลาย session ทำงานในหน้าต่าง Studio เดียวกันได้ โดยไม่เขียนทับ ไม่ undo งาน และไม่หยุด playtest ของกันและกัน
  - **เจ้าของกับสมาชิก:** session แรกที่เชื่อมเป็นเจ้าของหน้าต่าง ตัวอื่นเข้าร่วมด้วย `studio join` หรือให้ผู้ใช้กด Connect ใน panel
  - **จองพื้นที่:** `studio lease` จอง subtree ที่จะแก้ การเขียนของ session อื่นในส่วนนั้นถูกปฏิเสธ (`LEASED`) ส่วนการอ่านไม่ถูกกัน การจองหมดอายุเองหลังไม่ใช้ 10 นาที (`ROBLOX_MCP_LEASE_IDLE_MS`) และ `studio release` คืนพื้นที่
  - **Playtest และ undo:** เฉพาะ session ที่เริ่ม playtest เท่านั้นที่หยุดหรือสั่งงานในนั้นได้ (`PLAYTEST_OWNED`) และ undo ย้อนเฉพาะงานของ session ตัวเอง
  - **รู้ว่าใครทำอะไร:** ผลลัพธ์ทุกคำสั่งใน Studio ที่ใช้ร่วมกันมี `broker_notice` บอกว่า session อื่นแก้อะไรไป และ `studio who` แสดงเจ้าของ สมาชิก การจอง และคำสั่งล่าสุด
  - **คิวและ timeout:** คิวสลับกันระหว่าง session และ timeout นับจากตอนคำสั่งถึง Studio ไม่ใช่ตอนเข้าคิว
  - **Broker รีสตาร์ต:** แต่ละ session ได้หน้าต่าง สถานะสมาชิก และการจองคืนเองภายใน 60 วินาที
- **แยก session ออกจากกันได้ (#132):** แต่ละ session แสดงเป็นชื่อ session ของ Claude Code (ชื่อที่เห็นในแอปหรือที่ตั้งด้วย `/rename`) ตามด้วย `#tag` 6 ตัว แทนชื่อโฟลเดอร์ จึงแยกหลาย session ในโฟลเดอร์เดียวกันได้ ถ้ายังไม่มีชื่อจะแสดงเป็น `<โฟลเดอร์> · <Handle>` และ `studio name` ตั้งชื่อเองได้
- **Panel แบบ Run Console (#131):** panel ใน Studio ออกแบบใหม่ มีป้ายสถานะ ปุ่ม Pause/Resume แถบคำสั่งที่กำลังรันพร้อมเวลา และรายการ Activity ที่กางอ่าน error ทั้งข้อความได้ แต่ละคำสั่งบอกว่า session ไหนส่งมา
- **เชื่อมหลาย session จาก panel (#132, #136):** Connect เพิ่ม session เข้ามาคู่กับตัวที่เชื่อมอยู่ ไม่สลับแทนที่ ส่วน Disconnect ถอดทีละ session และ session ที่ถูกถอดจะเข้าหน้าต่างนั้นไม่ได้อีกจนกว่าจะกด Connect ให้ใหม่ (`PANEL_DISCONNECTED`) เมื่อเจ้าของออก สมาชิกที่เข้ามาก่อนขึ้นเป็นเจ้าของแทน
- **`studio` มี action ใหม่ (#132):** `join`, `name`, `lease`, `release`, `who`
- **แก้:** `claim.ttl_ms` ของ `studio attach` ไม่เคยถูกนำไปใช้ ตอนนี้ใช้ค่าที่ส่งมาแล้ว (#132)
- **skill `roblox-dev`:** บทเรียน 6 ชุดจาก Last Letter, base-battle, Sweeper และการถ่าย playtest (#128), กฎห้ามทำเงาสะท้อนปลอมบนปุ่ม (#129), บทเรียน HUD halftone และการย้ายร้าน UGC เข้า Studio (#130)
- **อัปเดตจาก v7.14.9:** ต้องติดตั้ง Studio plugin ใหม่ (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) แล้ว Reload plugin ในทุกหน้าต่าง Studio ตอนที่ไม่มีคำสั่งกำลังรัน จากนั้นปิด Claude Code ทุก session เพื่อให้ broker ตัวเก่าปล่อยพอร์ต ถ้า broker ยังเป็นรุ่นเก่า action ใหม่จะตอบ `BROKER_OUTDATED` ส่วน add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน

### v7.14.9 — `roblox-dev`: เลิกกฎพิธีกรรม + ไม่มีบรรทัด "Save place" แล้ว

- **ลบบรรทัด "อย่าลืมกด Save place (Ctrl+S)" ออกจาก skill (#126):** รวมถึงโน้ต "งานใน Studio ยังไม่ได้ save" ไม่มีบรรทัดปิดตายตัวแล้ว
- **กฎ "ทุก turn / ทุกงาน" ทำงานเฉพาะตอนที่เกี่ยวข้อง (#126):** สรุปท้ายรายงานมีเฉพาะ turn ที่เปลี่ยนอะไรจริง ("ดูใน Studio" เฉพาะเมื่อ Studio เปลี่ยน), คำถาม / อ่าน log / เทรนออฟไลน์ ไม่ต้องเลือก lane หรือวางแผน, เช็ก Studio / git / screenshot / lint / commit / บทเรียน / memory เฉพาะสิ่งที่งานนั้นแตะ กฎความปลอดภัยยังทำทุกครั้ง
- **CI ของ server กลับมาเขียว (#126):** แก้ถ้อยคำใน `ugc-items.md` ที่ test lures จับว่าเป็นข้อความสั่ง agent

### v7.14.8 — `view` ถ่ายเฉพาะหน้าต่าง Studio + ภาพ pixel + บทเรียนชุดใหม่

- **`view screenshot` / `view diff` ถ่ายเฉพาะหน้าต่าง Studio เสมอ (#124):** ไม่มีการถ่ายทั้งจอแล้ว (ตัด `source: "screen"` ออก) หน้าต่างอื่นที่บังอยู่จะไม่ติดมาในภาพ และถ่ายได้แม้หน้าต่างถูกบังจนมิด `region` ยังใช้พิกัดหน้าจอ แต่ตัดจากภาพหน้าต่าง Studio
- **หาหน้าต่างของ place ที่เปิดจากไฟล์เจอแล้ว (#124, จาก #107):** ชื่อหน้าต่างเป็น path เต็ม เดิมหาไม่เจอแล้วไปถ่าย Studio ตัวอื่นแทน
- **ภาพอ้างอิงสไตล์ pixel (#123):** สำหรับ UI, VFX, การสร้างฉาก และโมเดล
- **บทเรียน `roblox-dev` (#101, #110–#118):** Free UGC Obby, Spirit gates + เส้นทาง, จำกัดอัตราเงินที่แลกได้, น้ำลุยได้, ปุ่มที่ UIScale เคลื่อนไหว, WaitForChild ค้างบนมือถือ, playbook UGC ผมและ aura, มุมโค้งของ panel ที่ขยาย และ lint บน subtree ที่ซ่อน

### v7.14.7 — skill `roblox-dev`: รวมบทเรียนทั้งหมดเข้า repo + บทเรียนจาก Cooking Battle

- **รวมบทเรียน roblox-dev ทุกที่เข้า repo (#100):**
  - 4 commit ที่ค้างอยู่บน `skill/production-flow`: ไม่ bake ขอบบน mesh ยาวบาง, เก็บ texture อัตโนมัติจากการอัปโหลด, ยิง ray เช็คพื้นเดินและ collider, จังหวะเส้นทาง Humanoid, gotcha ของ weld CFrame, อ่านค่า emitter ก่อนตัด particle
  - บทเรียน Cooking Battle 15 ข้อจาก shared memory: Motor6D ที่ย้ายข้ามโมเดลไม่ทำงานฝั่ง client, CSG ไม่รับ mesh จาก Blender, PreloadAsync กับ id แบบ string ดึงได้แค่รูป, ความสูง avatar, CharacterAdded มาก่อนวางจุดเกิด, ฝาที่เปิดได้ต้องมีช่องจริง ฯลฯ
  - หมวดใหม่ Last Letter: Studio จับคู่ผิด, long string ทิ้งบรรทัดแรก, push module ใหญ่, Jump ตอนนั่ง, พิมพ์โดยไม่มี TextBox
- **collision แบบ Box สำหรับเคาน์เตอร์และตู้ (#108):** hull แบบ Default ลาดตามประตู ปุ่ม และฐาน จนผู้เล่นปีนขึ้นเคาน์เตอร์ได้ สคริปต์ตั้ง CollisionFidelity ไม่ได้ ให้ใช้ `instance set` ของ roblox-mcp (ลูกที่ชื่อซ้ำต้องเปลี่ยนชื่อชั่วคราวก่อน)
- **หน้า mesh จาก Blender (#108):** สร้างหันหน้า −Y จะได้หน้าที่ +LookVector ใน Roblox วางด้วย `CFrame.lookAt(pos, pos + front)` แล้วพิสูจน์ด้วย probe clone ใน Workspace
- **การจับคู่ `view` (#108):** อาจค้างอยู่กับ Studio ของโปรเจกต์อื่น แม้แต่ play server และ id ของ Studio เปลี่ยนหลังเปิดใหม่ ให้ `studio list` แล้ว `studio attach` ก่อนถ่ายภาพ
- **CI (#106):** เหลือ 2 job บน Linux (Node 22) ให้พอกับโควตา Actions ฟรี ก่อน release ต้องรันเทสต์ server บน Windows ด้วย

### v7.14.6 — skill `scripting`: กฎเขียนโค้ดของเจ้าของ

- **buffer:** boolean จำนวนมาก (หลักร้อยขึ้นไป) อัดเหลือตัวละ 1 bit (0 = false, 1 = true) ด้วย `bit32`, number ใช้ชนิดที่เล็กที่สุดที่พอกับช่วงค่า, string เก็บด้วย `buffer.writestring` โดยมีความยาวนำหน้า ส่วนค่าเดี่ยวหรือ record เล็กยังใช้ค่าธรรมดา
- **Library open source:** โซนใช้ ZonePlus, ข้อมูลผู้เล่นใช้ ProfileStore (Gaxia มีทั้งคู่) ล็อกเวอร์ชันที่ใช้, เช็ก license, อ่านโค้ดก่อนกด Play ครั้งแรก
- **ตาราง:** สร้าง record ด้วย literal เดียว `{ health = 100 }` แทน `{}` แล้วค่อยใส่ field
- **จัดเรียงโค้ด:** กลุ่มบรรทัดประกาศ (services, `require`, ค่าคงที่) จัด `=` ให้ตรงคอลัมน์ หรือเรียงบรรทัดตามความยาว (ยาวไปสั้นหรือสั้นไปยาว) แบบเดียวต่อกลุ่ม ไม่รัน StyLua ทับ ตัวอย่าง CoinSpinner จัด `=` ตรงกันแล้ว
- **`const`:** ใช้ทุกที่ที่ค่าไม่เปลี่ยน เหตุผลแก้เป็นความปลอดภัย (คอมไพเลอร์กันการกำหนดค่าใหม่) ไม่ใช่ความเร็ว เพราะเร็วเท่า `local` ที่ไม่ถูกกำหนดใหม่ (#103)

### v7.14.5 — skill `roblox-dev`: playbook จากเกม Free UGC Obby + AFK

- **ขั้นตอนทำ feature/แก้ defect (`references/workflow.md`):** Step 1–5 ตั้งแต่สำรวจ, design gate, brief, สร้าง, เขียนโค้ด, ผ่าน gate จนรายงาน งานจะ "เสร็จ" ได้ต้องผ่าน gate ของ Step 5 พร้อมหลักฐาน
- **quality gates (`references/quality-gates.md`):** z-fighting, จุดต่อ flush, mesh ผิวเรียบ, การ publish mesh, UI inset, การเซฟ place พร้อมสคริปต์เช็กใน `references/scripts/` (เช่น `zfight_parts`, `joint_check`, `mesh_overlap_check`, `route_clearance`, `scene_health`)
- **ไฟล์ใหม่ `references/obby-ugc-patterns.md`:** ระบบแต้ม, anti-cheat แบบล็อกการแลกรางวัล, ตารางระยะช่องว่าง, ด่านน้ำ, LaunchPad/Updraft, ร้านค้า
- **ไฟล์ใหม่ `references/ugc-items.md`:** ค่าธรรมเนียมและข้อจำกัด, accessory จาก Blender พร้อม texture, อัปโหลดในนามกลุ่มโดยไม่ใช้ Open Cloud, handle ของ accessory, เสื้อ/กางเกง classic, พื้นหลัง
- **ไฟล์ใหม่อื่นๆ:**
  - `references/gameplay-and-ui.md`: ระบบแข่งแบบ server เป็นผู้ตัดสินและ HUD
  - `references/side-view-games.md`: เกมมุมข้าง 2.5D (1v4 แบบไล่จับ, obby co-op 2 คน)
  - `references/studio-gotchas.md`: รูปแบบและข้อจำกัดของ tool
  - `references/roblox-official-skills.md`: ควรโหลดสกิล rbx-* ของ Roblox ตัวไหนเมื่อไร
- **`persistent-meshes.md`:** CreateAssetAsync ใช้ได้อีกครั้ง และวิธีอัปโหลด part จาก `mesh` ใหม่ในนามกลุ่ม
- **กฎใหม่ใน SKILL.md:** เงินและการ publish ต้องได้คำ OK ทีละรายการ, มาตรฐานคุณภาพ, ห้ามยุ่งกับเกมที่เจ้าของกำลังเล่น
- **บทเรียนใหม่ใน `LESSONS.md`:** ธีมตามเทศกาล (แสงที่ย้อนได้ + ของตกแต่งติด tag), layout lobby ตามแกน, โบนัสกลุ่ม/โฆษณา +10%, ตัวสร้างด่านวงแหวน 50 ด่าน และอื่นๆ (#94)

### v7.14.4 — skill `roblox-dev`: ขั้นตอนผลิตเกมแบบมี gate, สไตล์ Soft Facet, บทเรียน Cooking Battle

- **ขั้นตอนผลิตเกม (`references/production-flow.md`):** แบ่งเป็นเฟสที่มี gate และเกณฑ์ผ่านเขียนไว้ชัด
  - blockout ที่ติด `Placeholder = true`
  - MAP-Design.md กับ vertical slice ก่อนผลิตโมเดลจำนวนมาก
  - โมเดลจริงทำใน Blender
  - ให้คนที่ไม่เห็นบริบทเดิมรีวิวแผน systems ก่อนเขียนโค้ด
  - มีเทมเพลต `templates/MAP-Design.md` และ `templates/UI-Design.md`
- **กฎการทำงานทุกงาน (`references/working-rules.md`):** เริ่มงาน, design gate, self-review ทีละ tile ก่อนส่ง gate, กฎ Blender, การลบและอัปโหลด, การตรวจก่อนรายงาน, การบันทึก และนิยามของงานเสร็จ
- **ไฟล์ใหม่ `references/art-swap.md`:** เปลี่ยนงาน part-built เป็น mesh ที่อัปโหลด ครอบคลุม staging, ทิศหน้า, การเก็บ FX, เครื่องเล่น, สี glow และการกวาดหาชิ้นซ้อนกัน
- **ไฟล์ใหม่ `references/soft-facet.md`:** สไตล์ mesh เหลี่ยมพร้อมเส้นขอบนุ่มที่ bake ลง texture
  - กฎ geometry
  - การปั้นในโค้ด (`cluster_canopy`, fit ให้พอดีกรอบเดิม)
  - ขั้นตอน bake กับสิ่งที่ต้องเช็ก
  - งบ triangle บนมือถือ
  - ขั้นตอนต่อ batch
- **ไฟล์ใหม่ `references/two-team-arena.md`:** สองทีมหันหน้าเข้าหากัน กล้องจากฝั่งตรงข้าม layout สมมาตรรอบจุด และสะท้อนฝั่งคู่แข่งบนแต่ละ client (#98)
- **การเลือก route ของแอนิเมชัน:**
  - แอนิเมชันตัวละคร R15 ทำใน Blender ได้ (ผู้ใช้ import ด้วย Animation Editor เอง)
  - สิ่งกีดขวางที่ผู้เล่นแตะต้องทำเป็นโค้ด ไม่ใช่แอนิเมชัน
  - orchestrator ส่งโมเดลจริงไปที่ `blender-builder` เมื่อโปรเจกต์ใช้ขั้นตอนผลิตเกม
- **บทเรียนใหม่ใน `LESSONS.md`:**
  - จาก Fable Runners ราว 120 ข้อ เช่น งบ triangle ต่อมุมกล้องด้วย `SceneTriangleCount`, งาน `script run` ยาวๆ ผ่าน `task.spawn`, ทดสอบ occluder ซ้ำใน Studio หลัง swap
  - จาก Cooking Battle 22 ข้อ เช่น รอ PlaceIdle ระหว่าง playtest, CanQuery บนชิ้นที่ชนได้, Rojo, Script Sync, วงแหวน progress (#93, #98)

### v7.14.3 — skill `mesh-modeling`: เอฟเฟกต์ inside-out จากหน้าด้านเดียว

- **ไฟล์ใหม่ `skills/mesh-modeling/inside-out.md`:** ใช้ op `flip` กับ `delete` ที่มีอยู่แล้วให้เกิดเอฟเฟกต์โดยตั้งใจ มี 4 สูตรที่รันทดสอบใน Studio แล้ว
  - ห้องตัดผนัง (diorama): ผนังด้านใกล้กับเพดานหายไปเองทุกมุมกล้อง
  - เส้นขอบการ์ตูน (inverted hull)
  - กำแพงที่มองทะลุได้ทางเดียว
  - คริสตัลที่เห็นเหลี่ยมด้านใน
- **กฎ 6 ข้อแบบผ่าน/ไม่ผ่าน:** ทาสีก่อน flip, `DoubleSided` ต้องเป็น false, ยกให้ลอยจากพื้น 0.05, ชิ้นช่วยปิด collision/query/shadow, เช็คจาก 2 ฝั่งตรงข้าม, publish เพื่อให้อยู่ถาวร
- **ตารางข้อผิดพลาดใน `SKILL.md`:** เพิ่มกรณี prop ที่มองทะลุเข้าไปได้โดยไม่ตั้งใจ (หน้าหันเข้าข้างใน) (#96)

### v7.14.2 — แก้ปัญหา Studio plugin ไม่ขึ้นใน Studio 0.743, ตัวนับตัวแปร local ใน CI, บทเรียนเกาะลอยฟ้า

- **แก้ plugin หาย:** Studio 0.743 ไม่ยอมโหลด plugin 7.14.1 เพราะตัวแปร local ใน chunk เดียวกันพุ่งถึง 216 ตัว เกินเพดาน 200 (`Out of local registers ... exceeded limit 200`) เลยไม่ขึ้นในรายการ Plugins ตอนนี้ย้าย helper ที่มีฟังก์ชันเดียวใช้ไปไว้ใน `do` block ลดเหลือ 193 (#90)
- **CI นับตัวแปร local:** เพิ่ม `plugin/test/locals.mjs` ที่นับตัวแปร local ที่ใช้อยู่พร้อมกันในแต่ละฟังก์ชัน ถ้าเกิน 200 CI จะ fail เพราะ `luau-compile` ปล่อยผ่านสิ่งที่ Studio ไม่ยอมรับ (#91)
- **skill `roblox-dev`:** มี `references/islands-and-hubs.md` ใหม่
  - เกาะรูปร่างอิสระที่สร้างจาก WedgePart และรั้วตามขอบโค้ง
  - ทำให้ระดับน้ำ Terrain ต่ำกว่าตลิ่ง
  - ใช้ ray ตรวจว่ามองไม่เห็นสนามแข่งจาก lobby
  - สูตรต้นโกงกางและสะพานไม้ (#89)
- **บทเรียนอื่น:** ตรวจความสมเหตุสมผลทั้งแมป (#87), ปรับประสิทธิภาพสำหรับมือถือ (#88), ลดโพลีโมเดลด้วย Blender แบบ headless และแปลงสี palette เป็น sRGB

### v7.14.1 — skill `roblox-dev`: ตรวจความสมเหตุสมผลก่อนส่งงาน

- **กฎข้อ 9 ใหม่:** ก่อนรายงานงานที่มองเห็นได้ ต้องตอบ 6 คำถาม: มาจากไหน ไปไหน อะไรรองรับ หันทางไหน ขนาดสมจริงไหม ทำตามฟิสิกส์ของตัวเองไหม รายละเอียดอยู่ใน `references/plausibility.md` มีวิธีแก้และสคริปต์ตรวจ (เก้าอี้หันหาโต๊ะ น้ำมีต้นน้ำ ของแตะพื้น)
- **บทเรียนใหม่ใน `LESSONS.md`:** beam น้ำต้องเต็มรางจากขอบถึงขอบ, ต่อ effect สองชิ้นด้วยการเลือนต่อกัน, น้ำตกต้องมีต้นน้ำ, เทียบสคริปต์ตรวจกับตัวอย่างที่ถูกก่อน และขั้นตอนออก release

### v7.14.0: ระบบความปลอดภัยของ asset และสคริปต์, `build lint` จับ part ซ้อนกัน, checkpoint ที่ย้อนกลับได้, skill `roblox-dev`
- **ตรวจ asset (vetting):**
  - ตัวตรวจทำงานใน Node มี 53 กฎ และถ้าตรวจไม่ได้จะถือว่าไม่ผ่าน (fail-closed)
  - `asset insert` สแกนก่อนนำเข้าเพลส
  - กฎใหม่ `hidden_host` จับสคริปต์ที่ซ่อนอยู่ใน effect หรือ Sky
  - `asset kit_audit` ตรวจ kit แบบอ่านอย่างเดียว แล้วบอกแผนสร้างใหม่ (#66, #68, #69)
- **ความปลอดภัย:**
  - tripwire ตรวจความสามารถอันตรายในโค้ด Luau ที่ agent เขียน (#67)
  - จับ lure แบบ "วางโค้ดใน Command Bar" และติดป้าย untrusted ให้ข้อความจากบุคคลที่สาม (#71)
- **`script`:**
  - อ่านจากบัฟเฟอร์ของ editor และเขียนแบบมี hash กันทับงานที่ยังไม่เซฟ พร้อม `script revert` (#65)
  - lint remote ที่เชื่อข้อมูลจาก client (#73)
  - lint ProcessReceipt และการเซฟข้อมูล (#75)
- **`explore`/`instance`:** checkpoint แบบละเอียด, diff ระดับ property และ restore ที่ยังใช้ได้หลัง playtest (#72)
- **`playtest run`:** เพิ่ม `client_code` สำหรับรันโค้ดฝั่ง client คู่กับฝั่ง server (#74)
- **`build lint`:** เพิ่มประเภท `hidden_part`, `poke_through` และ model ที่ทะลุกัน (#62)
- **skill:**
  - `building` มี style guide (classic stud, low-poly, cartoon) และ rubric ไว้ตัดสินฉาก (#80)
  - skill ใหม่ `roblox-dev` รวมบทเรียนจากโปรเจกต์จริง เช่น mesh ถาวรผ่าน Open Cloud, น้ำไหลด้วย Beam และกฎออกแบบด่านแข่ง orchestrator โหลด skill นี้ให้อัตโนมัติ (#82)
- **อื่น ๆ:**
  - คำอธิบาย tool schema สั้นลง 17% (#64)
  - แก้ race ของ broker และเทสต์ที่บางครั้งผ่านบางครั้งไม่ผ่าน (#63, #70, #77, #78, #79)
  - แก้ข้อย่อยจากการ review (#81)
- **อัปเดตจาก v7.13.x:** อัปเดต plugin ของ Claude Code แล้วปิดทุก session จากนั้นรัน `/roblox-mcp:setup` แล้ว reload plugin ใน Studio

### v7.13.0 — `uikit` ได้หน้าตาแบบเกมจริงและหน้าเต็มจอ, `build lint` จับของที่ลอย
- **ธีมใหม่ `gacha-gold`:** และ `candy-night` ได้ขอบล่างใต้ปุ่ม สีตาม rarity ปุ่ม premium สีทอง และตัวเลขมีขอบ ขอบตัวอักษรนับรวมในค่า contrast ด้วย (#58)
- **ปุ่มและการ์ด:** หน้าปุ่มมีขอบบน แบ่งสองโทน เงา และขอบล่าง (วาดด้วย UIGradient) การ์ดมีขอบล่าง และ panel มีกรอบ (#58)
- **ไอเทม:** rarity เปลี่ยนสีชื่อและวาดเส้นในการ์ด สถานะ OWNED/EQUIPPED เป็นชิป ไอเทมที่ล็อกมีรูปกุญแจ ธีมที่ไม่มีสี rarity จะบอกใน `left_out` (#58)
- **component ใหม่:** `ListRow` (ไอคอน หัวเรื่องกับคำอธิบาย ค่า และปุ่ม) กับ `Tabs` (แถบแท็บบนสุดของ Panel) (#58)
- **หน้าเต็มจอและ dialog:** Panel `"size": "full"` มีฉากหลังมืด (`dim`) เนื้อหาในหน้าเต็มจอขยายได้ไม่เกิน 1.6 เท่าเหมือนหน้าต่าง จอใหญ่จึงได้แถวและคอลัมน์เพิ่ม ไม่ใช่ปุ่มใหญ่ขึ้น ส่วนที่เติมเต็มหน้าเป็นแอ่งสี `track` หน้าที่เนื้อหาน้อยแสดงเป็นหน้าต่างใหญ่สุด (#58)
- **`ui lint`:** อ่าน UIStroke ทุกตัว แถวที่มีพื้นของตัวเองห่างกัน 6 px ได้ และ `near_edge` ไม่นับขอบของ ScrollingFrame ตามแกนที่เลื่อน เนื้อหาที่เลื่อนได้จึงลอดขอบได้ (#58)
- **`build lint` ประเภทใหม่ `floating`:** โครงสร้าง anchor ที่ลอยเกิน 0.5 stud โดยไม่มีอะไรรองรับ บอกระยะ ของที่อยู่ข้างใต้ และวิธีแก้ (`build drop` หรือ `build pivot`) ข้ามได้ด้วย attribute `FloatsOnPurpose` หรือชื่อเช่น cloud, balloon, float (#60)
- **อัปเดตจาก v7.12.x:** รัน `/roblox-mcp:setup` แล้ว reload plugin ใน Studio

### v7.12.0 — `build lint` รายงานครบทุกประเภท นับงบทั้งเพลส และเร็วขึ้นในจุดที่ part หนาแน่น
- **จำกัด 60 ปัญหาแบบสลับประเภท:** ดึงปัญหาจากแต่ละประเภทวนกันไป ประเภทที่มีปัญหาเยอะจึงไม่บังประเภทอื่น ฟิลด์ใหม่ `truncated` บอกจำนวนที่ตัดออก ส่วน `counts` ยังนับทุกปัญหา (#57)
- **`part_budget`:** นับ part ทั้ง Workspace แม้ส่ง `paths` มาตรวจโซนเดียว และบอกจำนวน part ใต้ `paths` ด้วย (#57)
- **ชื่อที่รายงาน:** ทุกปัญหาชี้เฉพาะของที่อยู่ใต้ `paths` โดย `z_fighting` ชี้ชิ้นที่เล็กกว่า (#57)
- **`z_fighting`:** นับหน้าที่ห่างกันไม่เกิน 0.05 stud ว่าอยู่ระนาบเดียวกัน (เดิม 0.01) และให้ขยับออกอย่างน้อย 0.1 stud ส่วนชิ้นที่บางกว่า 0.1 stud (เช่นพรมบนพื้น) ให้ทำให้หนาขึ้นแทน (#57)
- **`hover_gap`:** ชิ้นที่ weld กับชิ้น anchor นับว่า anchor แล้ว และรังสีที่ยิงลงจากฐานไม่ชนชิ้นในกลุ่มเดียวกันเอง (#57)
- **`shadow_lights`:** วัดจุดระหว่างดวงไฟด้วย ไฟที่วางเป็นวง 5–7 ดวงจึงถูกตรวจเจอตรงกลางวง (#57)
- **`unreachable`:** หยุดหาเส้นทางเมื่อครบ 60 วินาที และบอกคู่ที่ข้ามไป goal ที่อยู่นอก Workspace จะได้ error (#57)
- **ความเร็ว:** แบ่ง cell ที่ part หนาแน่นให้เล็กลง part เล็กกว่า 1 stud จำนวน 4,096 ชิ้นใน cell เดียวใช้เวลาจาก 3.9 วินาทีลดเหลือไม่ถึง 0.5 วินาที (#57)
- **อัปเดตจาก v7.11.x:** รัน `/roblox-mcp:setup` แล้ว reload plugin ใน Studio

### v7.11.0 — `build lint` ตรวจฉาก 3D และ tool ใหม่ `uikit` สร้าง GUI จาก component
- **`build lint`:** ตรวจฉากใน Workspace (หรือเฉพาะ `paths`) โดยไม่แก้อะไรในเพลส ทุกปัญหาบอกวิธีแก้ใน `detail` (#54)
  - `hover_gap` ชิ้นลอยเหนือพื้น 0.05–0.5 stud, `will_fall` ชิ้นไม่ anchor ที่ไม่มีอะไรยึด, `z_fighting` หน้าซ้อนกันกระพริบ, `duplicate` ชิ้นซ้ำตำแหน่งเดียวกัน
  - `shadow_lights` จุดที่ไฟเงามากกว่า 4 ดวงส่องถึง, `part_budget` จำนวน part เกินงบ, `unreachable` เดินจาก SpawnLocation (หรือ `start`) ไปยัง `goals` ไม่ถึง
  - `stats` นับ part, ไฟ, triangle ของ mesh และ union
- **tool ใหม่ `uikit` (ตัวที่ 18):** model เลือก component และเขียนข้อความ ส่วน kit กำหนดขนาด ระยะห่าง สี และฟอนต์เอง (#55)
  - `catalog` ดู component และ theme, `build` สร้างจาก `spec` ในหนึ่ง undo, `check` ตรวจ GUI, `retheme` เปลี่ยน theme โดยเก็บส่วนที่แก้มือไว้
  - ตรวจ layout บนทั้ง 7 ขนาดจอก่อนสร้าง และซ่อมให้เองสูงสุด 2 รอบ ผลลัพธ์เป็น `PASS`, `NEEDS` (แต่ละปัญหามี `next` บอกสิ่งที่ต้องแก้) หรือ `WAIT_SCREEN`
  - skill ใหม่ `ui-kit` และ agent `roblox-ui` ใช้ `uikit` ก่อน
- **อัปเดตจาก v7.10.x:** รัน `/roblox-mcp:setup` แล้ว reload plugin ใน Studio

### v7.10.0 — ยกไหล่อัตโนมัติเมื่อยกแขนสูง และโน้ตท่าเต้นใน skill animation
- **ยกไหล่:** `animation create` ยกไหล่ของ rig R15 ขึ้นเล็กน้อยเมื่อแขนยกเกินระดับไหล่ (0 ที่ 90° ค่อยๆ ขึ้นถึง 0.2 × ความกว้างแขนที่ 150°) เหมือน emote ของมือโปร ข้อต่อยังอยู่ที่เดิม และท่าที่ใส่ `position` เองไม่ถูกแตะ ผลลัพธ์บอกจำนวนใน `shoulder_lifts` (#52)
- **skill animation:** เพิ่มวิธีต่อไปนี้ (#52)
  - ยกแขนสุดแบบบิดแขนเหมือน Celebrate
  - ใบหน้ายิ้มผ่าน `FaceControls`
  - เท้าติดพื้นด้วย IK ขา
  - ท่าวนที่ลื่นไม่แข็งแบบ robot: ใช้เส้นโค้งต่อเนื่องที่ส่วนปลายช้ากว่าส่วนต้นเล็กน้อย แล้ว bake ที่ 30 fps
- **อัปเดตจาก v7.9.x:** รัน `/roblox-mcp:setup` แล้ว reload plugin ใน Studio

### v7.9.0 — เปลี่ยนชื่อ plugin และ add-on จาก Multi-AI เป็น Roblox MCP
- **plugin ของ Studio:** ไฟล์ชื่อ `RobloxMCP.lua` แล้ว (เดิม `MultiAIPlugin.lua`) รายการ plugin ใน Studio จึงขึ้นว่า RobloxMCP (#49)
  - `sync-plugin.ps1` และ `/roblox-mcp:setup` ลบไฟล์ `MultiAIPlugin.lua` เก่าออกให้ Studio ไม่โหลด plugin สองตัวพร้อมกัน
  - ค่าที่ plugin เก็บไว้ใน Studio และตำแหน่งหน้าต่าง panel ยังอยู่เหมือนเดิม
- **add-on ของ Blender:** ไฟล์ชื่อ `RobloxMCP_Blender.py` ชื่อในรายการ add-on คือ "Roblox MCP Blender Bridge" และแท็บใน sidebar คือ "Roblox MCP"
  - `sync-blender-addon.ps1` ลบไฟล์ `MultiAI_Blender.py` เก่าออก ถ้า Blender ยังแสดง "Multi-AI Blender Bridge" ให้ปิดมันแล้วเปิด Blender ใหม่
- **อัปเดตจาก v7.8.x:** รัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ชื่อใหม่ ถ้าใช้ Blender ให้รัน `sync-blender-addon.ps1` แล้วเปิด add-on "Roblox MCP Blender Bridge"

### v7.8.0 — คำเตือนชิ้นลอยบอกวิธีแก้ และ op `settle` แก้ให้เอง
- **คำเตือนชิ้นลอยบอกวิธีแก้แต่ละชิ้น:** ต่อท้ายแต่ละชิ้น (หรือกลุ่มชิ้นที่แตะกัน `(3 pieces)`) ด้วย `move [dx, dy, dz]` คือระยะที่ต้องเลื่อนให้จมลงไปในชิ้นที่รับมันได้ใกล้ที่สุด 15% (#47)
  - ชิ้นที่ต่อกันเป็นสาย (หางหลายท่อน, หัวที่ต่อจากคอ) เลื่อนตามกันตามลำดับ
  - ตัวเลขอยู่ใน frame ของ part เมื่อโค้ดของ call ใช้ frame นั้น (op `run` หรือ op ที่ไม่ได้ใส่ `space: "world"`) ไม่อย่างนั้นอยู่ใน world
  - ถ้าตัวหลักลอยเหนือขา จะบอกระยะที่ตัวหลักต้องลงมา และถ้าลงไม่ได้ จะบอกว่าต้องแก้อะไรในโค้ด: ชิ้นที่ห้อยต่ำสุด (เช่น หาง) แตะพื้นก่อน (บอกจำนวน stud ที่ขาต้องยาวขึ้น หรือที่หางต้องยกขึ้น) หรือขาอยู่นอกความกว้างของตัว
  - ชิ้นที่แก้ด้วยการเลื่อนไม่ได้ จะมี `no move` พร้อมเหตุผล
- **op ใหม่ `settle`:** ใส่ `{op: "settle"}` ต่อจาก op ที่สร้างชิ้น แล้วมันจะเลื่อนทุกชิ้นตามที่คำเตือนบอก ตรวจซ้ำ ทำได้สูงสุด 3 รอบ และแสดงรายการชิ้นที่เลื่อนไว้ใน `ops`
  - ถ้ายังมีคำเตือนเหลือหลัง `settle` ข้อความจะบอกว่าต้องแก้ชิ้นเหล่านั้นในโค้ดเอง
  - `run` ไม่รับจุดที่ไม่ใช่ตัวเลขจำกัด (เช่น หารด้วยศูนย์) และบอก index ของจุดนั้น
- **part รอบข้างรับชิ้นที่แตะมันได้:** `mesh create` และ `mesh edit` ส่ง part อื่นใน Model หรือ Folder เดียวกันเข้าไปในการตรวจด้วย
  - part จะรับชิ้นที่แตะมันได้ก็ต่อเมื่อตัวมันเองมีอะไรรองรับ: แตะพื้น, แตะ part ที่แตะพื้น, หรือแตะชิ้นของ part นี้ที่แตะพื้น
  - part ที่ลอยทั้งคู่จะไม่ค้ำกันเอง: ตัวที่ลอยเหนือ part ขาจะถูกเตือน และปีก ตา หรือเขาที่เกาะอยู่บนตัวนั้นจะขึ้นว่า `it rests on another part that floats itself` เพื่อรอให้แก้ตัวก่อน
  - ไม่นับ part ที่ล่องหน, HumanoidRootPart และ part ชื่อเดียวกัน
  - ตา เขา หรือหางที่ลอยแยกออกจากตัวจะถูกเตือน ส่วนหินที่จมดินอยู่ข้างสัตว์ที่ยืนบนขาตัวเองจะไม่ทำให้เตือนผิด (แต่ควรเก็บเฉพาะ part ของสัตว์ไว้ใน Folder ของมัน)
- **คู่มือ `creatures.md`:** ทุก part ใช้ `run` แล้ว `settle` แล้ว op ด้านสี ให้สร้าง part ตัวก่อน แล้ว edit ตัวอีกครั้งหลังสร้าง part อื่นครบ ตรวจรอยต่อระหว่าง part ในมุมหน้าและมุมข้าง และห้ามลบหรือย่อชิ้นตาม brief เพื่อให้คำเตือนหาย
- **ผล benchmark:** haiku ปั้นสัตว์ 6 ชนิด (กวาง ปู นกฮูก ม้า ด้วง นกแก้ว) ชนิดละ 2 ครั้ง
  - คู่มือ v7.7.0: ไม่มีชิ้นลอยตอนจบ 8/12 ตัว
  - เวอร์ชันนี้: ไม่มีชิ้นลอยตอนจบ 12/12 ตัว ทั้งสองรอบ (ก่อนและหลังแก้ตามรีวิวรอบสุดท้าย)
- **อัปเดตจาก v7.7.x:** `settle` และการตรวจแบบใหม่อยู่ใน plugin ของ Studio จึงต้องรัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ตัวใหม่

### v7.7.0 — helper ปั้นสิ่งมีชีวิตอยู่ใน `kit` แล้ว และเตือนชิ้นลอยได้แม่นขึ้น
- **helper ปั้นสิ่งมีชีวิตย้ายเข้า plugin:** โค้ดใน op `run` เรียก helper เหล่านี้ได้เลย ไม่ต้องแปะ `creature-kit.luau` 260 บรรทัดไว้บนสุดของทุก `run` อีก (ไฟล์นี้ถูกลบแล้ว) (#45)
  - `kit.tube`, `kit.blob`, `kit.spike`, `kit.membrane`
  - `kit.curve`, `kit.curveAt`, `kit.bow`
  - `kit.pose` + `kit.transform`, `kit.mirrorFaces`, `kit.smoothstep`
- **สีของ helper:** ส่งเป็น Color3, function หรือ nil (nil คือใช้สีของ part)
  - `mesh edit` ของ mesh ที่มีสีแล้ว จะใช้สีตั้งต้นที่เก็บไว้บน part (`McpMeshFill`) ชิ้นที่ไม่ได้ใส่สีจึงไม่กลายเป็นสีขาวอีก
- **เตือนชิ้นลอยได้แม่นขึ้น:** เดิมถือว่าชิ้นติดกันเมื่อกรอบของมันซ้อนกัน หัวที่ลอยอยู่ข้างคอ หรือขาที่ลอยอยู่ข้างตัว จึงไม่ถูกเตือน ตอนนี้ต้องแตะกันจริงอย่างใดอย่างหนึ่ง (#45)
  - จุดของชิ้นหนึ่งห่างผิวอีกชิ้นไม่เกิน 0.15–0.3 stud
  - ขอบของชิ้นหนึ่งทะลุหน้าของอีกชิ้น
  - ชิ้นหนึ่งอยู่ข้างในอีกชิ้น
- **ข้อความเตือนบอกมากขึ้น:**
  - ตำแหน่งและช่วงความสูง (`y 1.2 to 3.2`) ของแต่ละชิ้นที่ลอย เรียงชิ้นใหญ่ก่อน จึงเห็นว่าห่างจากชิ้นที่ควรวางอยู่เท่าไร
  - ถ้าตัวหลักเองที่ลอยจากพื้น จะบอกแยกไว้ พร้อมรายชื่อชิ้นอื่นที่ลอยด้วย
  - part ที่มีชิ้นแยกเกิน 2,000 ชิ้นจะได้ note ว่าข้ามการตรวจ
- **ตรวจเร็วขึ้นมาก:** plane 64 stud กับก้อนหิน จาก 9.5 วินาทีเหลือไม่กี่ ms
- **คู่มือ `creatures.md` เขียนใหม่ตาม API ของ `kit`:**
  - template ใหม่ที่ทดสอบแล้ว: `animals/wolf.luau` (สัตว์สี่ขา) และ `animals/scorpion.luau` (สัตว์ข้อปล้อง)
  - สูตรใหม่: ย่อ/ขยายหมาป่าไปเป็นกวาง ม้า แมว หรือหมี, ขาแมลงและขาปูที่เห็นข้อพับ, นกเกาะคอน
  - checklist ข้อ 7 เป็นคำถามตอบใช่/ไม่ใช่
  - มีกฎที่ได้จากมังกร จากการรีวิว 4 รอบ และจาก benchmark ของ agent ตัวเล็ก
- **ผล benchmark:** ให้ sonnet (effort ต่ำ) ปั้นสัตว์ที่ไม่เคยเห็น แล้วให้กรรมการ blind ให้คะแนน (#45)
  - รอบ 2: คะแนนเพิ่มจาก 5.41 (ไม่มีคู่มือ) เป็น 6.49 (คู่มือ kit)
  - รอบ 3: คู่มือที่แก้ตามจุดที่พลาดได้ 6.74 เทียบกับ 5.94 ของคู่มือก่อนแก้
- **อัปเดตจาก v7.6.x:** `kit.tube` และ helper อื่นอยู่ใน plugin ของ Studio จึงต้องรัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ตัวใหม่ ถ้า plugin ยังเป็นตัวเก่า บรรทัดที่เรียก helper จะ error ว่า `attempt to call a nil value`

### v7.6.0 — tool ใหม่ `monetize`: ขายของในเกมผ่าน Open Cloud
- **`monetize` (tool ที่ 17):** จัดการ developer product, game pass และขนาด server ของเกมที่ publish แล้ว ผ่าน Open Cloud (#42)
  - `list`: ดู product และ pass ทั้งหมด พร้อม id ราคา และสถานะวางขาย
  - `create` / `update`: สร้างหรือแก้ชื่อ ราคา คำอธิบาย ไอคอน และสถานะวางขาย ลบไม่ได้ ถ้าจะเลิกขายให้ตั้ง `for_sale: false` ส่วน pass ที่สร้างใหม่จะยังไม่วางขายจนกว่าจะสั่ง เพราะ pass ที่วางขายจะขึ้นในแท็บ Store ของเกมทันที
  - `check`: เทียบ id ใน script ของ place ที่เปิดใน Studio กับของจริงในเกม แล้วบอก id ที่ไม่ใช่ของเกมนี้, ค่า `= 0` ที่ยังไม่ได้ใส่, ของที่วางขายแต่ไม่มี script ไหนใช้, ของที่ script ใช้แต่ปิดขายไปแล้ว, id ของ product ที่ไปอยู่ในช่องของ pass (หรือกลับกัน) และราคาใน script ที่ไม่ตรงกับราคาจริง id ที่อยู่ใน comment ไม่นับ
  - `settings`: อ่านหรือตั้งจำนวนผู้เล่นสูงสุดต่อ server
  - ถ้าไม่ใส่ `universe` จะใช้เกมของ place ที่เปิดอยู่ใน Studio (place ต้อง publish แล้ว)
- **ต้องให้ผู้ใช้ตกลงก่อน:** `create`, `update` และ `settings` ที่ตั้ง `server_size` เปลี่ยนเกมจริง agent ต้องบอกเกม ชนิด ชื่อ และราคา แล้วรอให้ผู้ใช้ตกลงก่อน orchestrator จะส่งงานนี้ให้ `roblox-scripter` เฉพาะรายการที่ผู้ใช้อนุมัติแล้ว
- **แก้:** `asset import` และ `animation publish` ใช้ Studio ตาม `ROBLOX_MCP_TARGET` เหมือน tool อื่นแล้ว (เดิมใช้แค่ `studio_target` ที่ส่งมากับการเรียก) (#42)
- **ตั้งค่า:** เพิ่ม scope ให้ `ROBLOX_OPEN_CLOUD_API_KEY` ได้แก่ `developer-product:read`/`write`, `game-pass:read`/`write` และ `universe.place:write` สำหรับเกมที่จะใช้
- **อัปเดตจาก v7.5.x:** tool ใหม่อยู่ฝั่ง server ทั้งหมด plugin ใน Studio เปลี่ยนแค่เลขเวอร์ชัน แต่ version check เทียบ major.minor จึงจะมีคำเตือนให้รัน `/roblox-mcp:setup` เพื่อให้เวอร์ชันตรงกัน

### v7.5.2 — คู่มือปั้นสิ่งมีชีวิตด้วย `mesh` (มังกร สัตว์ มอนสเตอร์)
- **คู่มือใหม่ `mesh-modeling/creatures.md`:** วิธีปั้นสิ่งมีชีวิตด้วยโค้ดใน op `run` ครอบคลุม:
  - การแบ่งชิ้นส่วน
  - build sheet พร้อมตัวเลขจริงของมังกร
  - สูตรทำแต่ละส่วน: กระดูกสันหลังแบบ sweep เดียวจากหัวถึงปลายหาง, หนามหลัง, การปั้นหัวในท่าตรงแล้วค่อยจัดท่า, ขาเป็นท่อต่อเนื่อง, พังผืดปีกแบบ Coons patch, ตาที่วางบนผิวทรงรี, ลมหายใจไฟ Neon กับ PointLight
  - checklist ผ่าน/ไม่ผ่าน 8 ข้อ
  - ตารางความผิดพลาดที่ทำให้ต้องปั้นใหม่ (#41)
- **`creature-kit.luau`:** ชุด helper สำหรับแปะไว้บนสุดของโค้ด `run` ได้แก่ `tube` (sweep ตาม Catmull-Rom พร้อม `lockUp` ที่กันหน้าตัดบิดตามแนวกระดูกสันหลัง), `blob`, `cone`, `pose`, `mirrorX` มีตัวอย่างที่ทดสอบใน Studio แล้ว 2 ตัว คืองู และมังกร 5 ชิ้น (`dragon/*.luau`) (#41)
- **`roblox-builder` ได้ tool `Read`:** skill ที่ preload ให้ agent มีแค่ SKILL.md เดิม builder จึงเปิดไฟล์ประกอบอย่าง `creatures.md`, kit และ `blueprints.md` ไม่ได้ ตอนนี้เปิดได้แล้ว (#41)
- **อัปเดตจาก v7.5.1:** รอบนี้เปลี่ยนแค่ skill กับ agent จึงไม่ต้องรัน `/roblox-mcp:setup` ใหม่ ยกเว้นคนที่ plugin ยังเป็น v7.5.0 ให้รันเพื่อรับ fix ของ v7.5.1

### v7.5.1 — `instance delete` นับตามจริง
- **`instance delete` ลบและนับ instance ละครั้ง:** เดิมถ้าส่ง path ที่ชี้ไป instance เดียวกันหลายครั้ง เช่น `Car.Wheel.Script` สี่ครั้งใน model ที่มีล้อชื่อ `Wheel` สี่ล้อ จะได้ `deleted: 4` ทั้งที่ลบจริงแค่ Script ของล้อแรก ตอนนี้ลบและนับ instance ละครั้ง แล้วตอบ `warnings` บอก path ที่ชี้ไป instance เดียวกัน และชื่อที่ซ้ำกับ instance อื่นในระดับเดียวกัน (path เข้าถึงได้แค่ตัวแรก ใช้ `explore find` ดูว่ามีกี่ตัว แล้วใช้ loop ใน `script run` จัดการทีละตัว) (#35)
- **อัปเดตจาก v7.5.0:** ส่วนที่แก้อยู่ใน plugin ของ Studio เลยต้องรัน `/roblox-mcp:setup` อีกครั้งเพื่อติดตั้ง plugin ตัวใหม่ เพราะ version check เทียบแค่ major.minor เลยจะไม่เตือนให้ติดตั้งใหม่เอง

### v7.5.0 — ปั้นโมเดลใน Studio ด้วย `mesh`, ตรวจ asset จาก Creator Store และ screenshot ตรง Studio ที่สั่ง
- **tool ใหม่ `mesh` (tool ที่ 16):** สร้าง MeshPart จาก primitive หรือแปลงจาก Part/Model เดิม แล้วปั้นต่อด้วย 34 op ได้แก่ deformer (taper, bend, twist, noise, …), แปรง sculpt 13 แบบ, extrude/inset, subdivide, mirror, สี vertex, UV และ `run` (Luau) แต่ละ call คือ undo หนึ่งขั้น source ถูกเก็บไปกับ place ส่วน `mesh publish` จะอัปโหลดเป็น Mesh asset เพื่อให้เห็นใน playtest และเกมจริง (ต้องถามผู้ใช้ก่อนทุกครั้ง) (#32)
- **`span: [a, b]`:** วางชิ้นที่เอียงหรือนอนอยู่ เช่น ท่อนไม้ คาน เสา เชือก หรือแผ่นหลังคา ด้วยจุดปลายสองจุดได้เลย ไม่ต้องคำนวณมุมเอง (#32)
- **เตือนชิ้นที่ลอย:** `create` และ `edit` จะบอกชิ้นที่ไม่ได้ติดกับอะไรเลย พร้อมตำแหน่งของแต่ละชิ้น (#32)
- **skill ใหม่ `mesh-modeling`:** มีกฎ build sheet pattern blueprint ที่ทดสอบแล้ว และ checklist ตรวจ preview ช่วยให้ agent ที่ reasoning ต่ำปั้นงานได้ใกล้ agent ระดับสูง roblox-builder โหลด skill นี้ให้อัตโนมัติ (#32)
- **skill ใหม่ `asset-vetting`:** เปลี่ยนการเลือก asset จาก Creator Store ให้เป็นด่านผ่าน/ไม่ผ่านแบบตายตัว 5 ด่าน (ตัวเลข: ฟรี, creator verified, votes ≥ 80%, งบ triangle, ไม่มีชื่อแบรนด์; หน้าตาเทียบกับสไตล์; กักไว้ใน `ServerStorage.Quarantine_<id>`; ลบ script ของคนอื่นเป็นค่าเริ่มต้น; ตรวจของที่เหลือ) agent ที่ใช้ asset โหลด skill นี้ให้อัตโนมัติ (#34)
- **`view screenshot` / `view diff` ถ่ายหน้าต่างของ Studio ที่ call ถูกส่งไปจริง:** เดิมเวลาเปิด Studio หลายตัว มันจะถ่ายตัวที่ใช้ RAM มากที่สุด (#30)
- **อัปเดตจาก v7.4.x:** รอบนี้เป็น minor release จึงต้องรัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ใน Studio ใหม่หนึ่งครั้ง (และ `sync-blender-addon.ps1` ถ้าใช้ Blender)

### v7.4.1 — broker ตายแล้วไม่ค้าง และ 413 ไม่หายบน Windows
- **broker ตายแล้ว session อื่นไม่ค้าง:** เดิมถ้า session ที่เปิด broker ไว้ถูกปิด session อื่นจะเรียก tool แล้วได้ `ECONNREFUSED` หรือ `NO_BROKER` จนกว่าจะรีสตาร์ท ตอนนี้ session ที่เจอจะเลือก broker ตัวใหม่เองแล้วส่งคำสั่งซ้ำหนึ่งครั้ง (#26)
- **ผลลัพธ์ที่ใหญ่เกิน 8 MB ได้ 413 ชัดเจน:** เดิม server ตัด connection ระหว่างที่ plugin ยังส่งไม่เสร็จ บน Windows เลยเห็นเป็น connection reset ตอนนี้ server อ่าน body ให้จบก่อนแล้วค่อยตอบ 413 `payload too large` (#31)
- **roblox-trends:** เพิ่มเอกสาร endpoint ค้นหา, Charts และราคา game pass กับ developer product ที่เรียกได้โดยไม่ต้องล็อกอิน และ `snapshot.py` ไม่พังเมื่อชื่อเกมมี emoji ตอนรันแบบส่ง output ไปไฟล์บน Windows (เช่น Task Scheduler) (#27)
- **อัปเดตจาก v7.4.0:** เป็น patch release ไม่ต้องติดตั้ง plugin ใน Studio ใหม่ แค่อัปเดต Claude Code plugin แล้วปิดทุก session ให้ broker ตัวใหม่เริ่มทำงาน (ถ้ายังอยู่ v7.3.x ให้รัน `/roblox-mcp:setup` หนึ่งครั้งตามหัวข้อ v7.4.0)

### v7.4.0 — ค้นหาและนำเข้า asset จาก Creator Store
- **`asset search`**: ค้น Creator Store ได้ตรงจาก tool (ไม่ต้องเปิด Studio ไม่ต้องใช้ key): Model, MeshPart, Decal, Audio, Video, FontFamily ค่าเริ่มต้นเอาเฉพาะของฟรีจาก creator ที่ verified แล้ว ผลลัพธ์บอก votes, จำนวน script/triangle, ความยาวเสียง, thumbnail และราคา + ลิงก์ร้านถ้าเป็นของเสียเงิน (ผู้ใช้ต้องซื้อเอง) (#28)
- **`asset insert` นำเข้า free asset ของคนอื่นได้แล้ว**: เดิม `InsertService:LoadAsset` ปฏิเสธ model ฟรีที่คนอื่นสร้าง ("User is not authorized") ตอนนี้ plugin สลับไปใช้ `GetObjects` ให้เอง, decal คืน `image` id สำหรับ UI, ปฏิเสธ id ที่เป็น Studio plugin และบอกสาเหตุเมื่อโหลดไม่ได้ (#28)
- **อัปเดตจาก v7.3.x:** รอบนี้เป็น minor release จึงต้องรัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ใน Studio ใหม่หนึ่งครั้ง (และ `sync-blender-addon.ps1` ถ้าใช้ Blender)

### v7.3.1 — แก้บั๊ก session ชนกัน
- **หลาย session ในโฟลเดอร์เดียวกัน:** เดิมถ้าเปิด Claude Code หลาย session ในโฟลเดอร์เดียว (แม้ session ที่เปิดค้างไว้เฉยๆ) session เหล่านั้นจะแย่ง token กันจนเรียก tool แล้วได้ `unauthorized` ตอนนี้ session ที่มาทีหลังจะได้ id ใหม่ของตัวเอง ส่วน session เดิมใช้งานต่อได้ (#24)
- **อัปเดตจาก v7.3.0:** เป็น patch release ไม่ต้องติดตั้ง plugin ใน Studio ใหม่ แค่อัปเดต Claude Code plugin แล้วปิดทุก session ให้ broker ตัวใหม่เริ่มทำงาน

### v7.3.0 — ย้าย GUI เดิมไปใช้ StyleSheet
- **`ui export`**: อ่าน GUI ที่หน้าตาอยู่บน instance (สร้างแบบ classic หรือทำมือ) ออกมาเป็น `sheet` (เรียก `ui style` ได้ทันที) และ `tree` (spec แบบ structure) โดยไม่แก้อะไร: สิ่งที่ทั้ง class ใช้ร่วมกันเป็น class rule, element ชื่อซ้ำกันเป็น role rule (`Slot3` → `.Slot`), ที่เหลือเป็น `#Name`, component เป็น `::` rule และสีที่ใช้ซ้ำเป็น token (#22)
- **`apply: true`**: แปลง ScreenGui ในที่เดิมเป็น undo step เดียว แล้วเทียบกับก่อนแปลง ค่าไหน sheet ทำไม่ได้จะใส่คืนบน instance (`restored`) และบอก element ที่ขยับ (`moved`) (#22)
- **`ui build merge: true`**: แก้ GUI แบบ structure ที่มีอยู่ตามชื่อแทนการสร้างใหม่ (`prune: true` ลบ element ที่ tree ไม่มี) (#22)
- **`ui lint`** เตือนปุ่มและข้อความใน ScreenGui ที่ตั้ง `ScreenInsets` เป็น None หรือ DeviceSafeInsets ซึ่งอาจโดนรอยบากหรือแถบบนของ Roblox บัง (#22)
- **อัปเดตจาก v7.2.x:** รอบนี้เป็น minor release จึงต้องรัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ใน Studio ใหม่หนึ่งครั้ง (และ `sync-blender-addon.ps1` ถ้าใช้ Blender)

### v7.2.0 — แต่ง UI ด้วย StyleSheet
- **`ui style`**: สร้างและแก้ StyleSheet ของ Roblox (UI Styling) ใน ReplicatedStorage.Design: token, rule ตาม selector (`Class`, `.tag`, `#Name`, `:Hover`, `:Press`, `::UICorner`), transition, container query และ `derives` ให้หลาย sheet ใช้ style กับ token ร่วมกันโดยตั้ง Priority ได้ (#20)
- **`ui build mode:"structure"`**: สร้างแค่โครงสร้าง GUI (class, ชื่อ, tag, ข้อความ, ลำดับ) ใส่ใน frame `Screen` แล้ว link กับ sheet หน้าตาทั้งหมดอยู่ใน sheet แก้ rule เดียวเปลี่ยนทุกจอ (#20)
- **`ui lint screens`**: จัด layout GUI บนจอเสมือน 7 ขนาด (มือถือ, แท็บเล็ต, PC, VR) หรือขนาดที่กำหนดเองเป็น `"WxH"` เช่น iPad แต่ละรุ่น แล้วตรวจจากค่าที่ style ใช้จริง รวมถึง rule ที่ถูกค่าบน instance บังหรือไม่ match อะไรเลย และ `ui inspect` แสดงค่าที่ style ใช้จริง (#20)
- **skill `ui-design` และ agent `roblox-ui` เขียนใหม่** ให้ใช้ StyleSheet เป็นหลัก (#20)
- **แผง Roblox MCP ใน Studio แสดงเวอร์ชันของ plugin** ที่ชื่อแผงและใน Output (#19)
- **อัปเดตจาก v7.1.x:** รอบนี้เป็น minor release จึงต้องรัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ใน Studio ใหม่หนึ่งครั้ง (และ `sync-blender-addon.ps1` ถ้าใช้ Blender)

### v7.1.0 — วิเคราะห์เทรนด์และออกแบบเกม
- **`/roblox-mcp:roblox-trends`**: สแกนเทรนด์ (researcher 4 ตัวค้นพร้อมกัน แล้วเช็กทุกเกมที่เจอกับ API สาธารณะของ Roblox), คิด concept เกม, ให้คะแนน idea ด้วย scorecard 8 ด้าน + 3 gate และตอบคำถามกลยุทธ์ (#17)
- **`/roblox-mcp:roblox-game-builder`**: เปลี่ยน concept ที่เลือกแล้วเป็น GDD, สเปรดชีต balancing ที่มีสูตรเชื่อมกัน, checklist ทดสอบความสนุก และ pitch deck (ต้องมี Python + `openpyxl` + `python-pptx`) (#17)
- **ฐานความรู้** 15 หัวข้อใน `knowledge/` (discovery, virality, retention, monetization สำหรับสตูดิโอเล็ก) และเครื่องมือเก็บสถิติ CCU/visits รายวันใน `tools/roblox-snapshot/` (#17)
- **เตือนเรื่องเวอร์ชันเฉพาะเมื่อ major.minor ต่างกัน**: อัปเดต patch ไม่ต้องติดตั้ง plugin ใหม่อีก และถ้า plugin ใหม่กว่า server จะบอกให้อัปเดต server แทน (#16)
- **อัปเดตจาก v7.0.x:** รอบนี้เป็น minor release จึงต้องรัน `/roblox-mcp:setup` เพื่อติดตั้ง plugin ใน Studio ใหม่หนึ่งครั้ง (และ `sync-blender-addon.ps1` ถ้าใช้ Blender)

### v7.0.1 — แก้บั๊ก 2 จุด
- **ความปลอดภัย:** log ของ server ไม่แสดง session token (`x-session-token`) ตรงๆ อีกแล้ว — header ที่ลงท้ายด้วย `-token`, `-key`, `-secret` รวมถึง `authorization`, `proxy-authorization` และ `cookie` จะแสดงเป็น `[REDACTED]` (#9)
- **เปิดครั้งแรก:** ถ้าหลาย session เปิดพร้อมกันหลังติดตั้งหรืออัปเดต plugin (เช่น เปิด Claude Code หลายหน้าต่าง) การติดตั้ง dependency จะรอคิวกันทีละตัว ไม่ลบไฟล์ของกันจน server เปิดไม่ขึ้น และถ้า dependency ไม่ครบ server จะบอกให้เชื่อมต่อใหม่แล้วติดตั้งให้ใหม่เอง (#8)
- **อัปเดตจาก v7.0.0:** plugin ใน Studio และ add-on ของ Blender เปลี่ยนแค่เลขเวอร์ชัน แต่ `studio status` และ `blender_scene status` จะเตือนว่าเวอร์ชันเก่ากว่า server จนกว่าจะติดตั้งใหม่ ให้รัน `/roblox-mcp:setup` (และ `sync-blender-addon.ps1` ถ้าใช้ Blender)

### v7.0.0 — เครื่องมือน้อยลง แต่ครอบคลุมทุกสายงาน + ออกแบบก่อนสร้าง
- รวม 85 tools เหลือ **15 tools ตามสายงาน** (แต่ละตัวมี `action`) และ Blender 16 tools เหลือ **7 tools** — model เลือก tool ถูกง่ายขึ้น ใช้ context น้อยลง และถ้าเรียกขาดพารามิเตอร์ จะได้ error บอกชัดว่าขาดอะไรก่อนถึง Studio
- **ออกแบบก่อนสร้าง**: tool `design` ดึงภาพอ้างอิงจากเว็บ, gen concept ด้วย OpenAI/Gemini, วาด wireframe/pixel art เอง — แล้วให้ผู้ใช้เลือก/อนุมัติก่อนสร้าง UI, โมเดล, แผนที่
- **UI**: แยกโครงสร้างกับหน้าตาแบบเว็บ: StyleSheet เก็บ token และ rule (ขนาด, สี, ฟอนต์, hover, container query) ส่วน GUI tree มีแค่โครงสร้าง แก้ rule เดียวเปลี่ยนทุกจอ + `ui lint` จำลองจอมือถือ, แท็บเล็ต, PC และ VR แล้วตรวจข้อความล้น, contrast ต่ำ, ปุ่มเล็กเกิน, หลุดจอ, ปุ่มทับกัน และ rule ที่ไม่ทำงาน + `ui export` ย้าย GUI เดิมไปใช้ StyleSheet ในที่เดิม โดยตรวจให้ว่าหน้าจอไม่เปลี่ยน
- **โมเดล**: pixel/voxel art (Studio และ Blender), low-poly (decimate + flat shading + ระบายสีตามหน้า + รวมเป็น palette texture เดียว), เช็กความพร้อมก่อนส่งเข้า Roblox, render ดูผลได้แม้ Blender ไม่มีหน้าต่าง, วางภาพ concept เป็น reference ใน Blender
- **Animation**: สร้าง rig R15/R6/custom (Motor6D), เขียน keyframe พร้อม easing และ marker สำหรับ sync เสียง/VFX, preview ท่าใน Edit mode, publish ผ่าน Open Cloud
- **เสียง/VFX**: ตรวจ sound id ก่อนใช้, mix ด้วย SoundGroup, VFX preset 16 แบบ + template ให้ script ใช้
- **โลก**: สร้าง instance แบบซ้อนกันในคำสั่งเดียว, แปลงค่าอัตโนมัติ (hex สี, UDim2, CFrame, sequence, enum), align/drop/pivot, CSG, weld, scatter, สร้าง terrain ด้วย noise, preset แสง/บรรยากาศ
- ทีม subagent เพิ่ม `roblox-animator` และ `roblox-fx` และมี skill ประจำแต่ละสายงาน (`ui-design`, `modeling`, `animation`, `audio-vfx`, `building`, `scripting`)
- **กฎการเขียนโค้ด** สำหรับโค้ดที่ agent เขียนลงเกม: มี type และ doc comment ครบ (Studio เติมคำให้อัตโนมัติ), เน้น performance ก่อนความสวย (`const`, จอง table พอดีขนาด, ใช้ pool แทนการ clone ทุกครั้ง, `buffer`, Parallel Luau, วัดผลก่อนและหลัง), ใช้ Gaxia Packages ในทุกเกมเป็นกฎบังคับ (gaxia-rbx-tools ฝังมาให้ และ `script install_gaxia` ติดตั้งลงเกมให้ เกมที่ยังไม่มีจะสร้างสคริปต์ใหม่ไม่ได้ จนกว่าจะติดตั้งหรือบันทึกเหตุผลของคุณไว้ในเกม ส่วนระบบที่ Gaxia ยังไม่มีและเกมอื่นใช้ได้ จะถูกเพิ่มเข้า Gaxia Packages) และ agent จะเสนอ refactor โค้ดเดิมของคุณแทนการแก้เอง
- ต้องติดตั้ง Studio plugin ใหม่ (`/roblox-mcp:setup` หรือ `.\sync-plugin.ps1`) — `studio status` จะเตือนถ้า plugin เก่ากว่า server

### v6.2.0 — Claude Code plugin
- ติดตั้งเป็น plugin ได้ในคำสั่งเดียว (`/plugin install roblox-mcp@roblox-mcp`) แล้วรัน `/roblox-mcp:setup`
- `ROBLOX_MCP_TOOLSETS` เปิดเฉพาะบางกลุ่มเครื่องมือได้; tool schema ใช้กับ Gemini ได้

ระบบ AI หลายตัวทำงานร่วมกันสร้างเกม Roblox ผ่าน Roblox Studio
ใช้ Claude Code เป็น Orchestrator และ MCP Server เป็นสะพานเชื่อมไปยัง Studio

```
You → Orchestrator (Claude Code) → ตกลงดีไซน์กับคุณ → [Designer / Builder / Scripter / UI / Animator / FX / Tester / Blender]
                                                         ↓
                                              MCP Server (Node.js)
                                                         ↓ HTTP :8765
                                              Roblox Studio Plugin
                                                         ↓
                                                  Roblox Studio
```

## ทีม Subagents

| Agent | Role | จุดเด่น |
|---|---|---|
| `roblox-designer` | วางแผนเกม + หา reference/concept | ทำก่อนใครเมื่อเริ่ม feature ใหม่; ไม่แก้ Studio |
| `roblox-builder` | สร้างโลก 3D (parts, ปั้น mesh, voxel, terrain, แสง) | ตรวจตัวเลข + screenshot ทุก milestone เทียบกับ reference |
| `roblox-scripter` | Server scripts / LocalScripts / Modules / data | --!strict, ตรวจ remote ฝั่ง server, smoke test ใน Play |
| `roblox-ui` | ScreenGuis, เมนู, HUD, ร้านค้า | StyleSheet (token + rule) + `ui lint` ทุกขนาดจอ + ทำตามดีไซน์ที่อนุมัติ |
| `roblox-animator` | rig + animation + script sync เสียง/VFX | timing/easing ตามหลักแอนิเมชัน, marker ทุกจังหวะ |
| `roblox-fx` | เสียง, เพลง, VFX | cue sheet, ตรวจ sound id, งบ particle |
| `roblox-tester` | Playtest ด้วย input จริง | ไม่มี tool เขียน — บังคับให้ทดสอบจริง |
| [`roblox-visual-reviewer`](agents/roblox-visual-reviewer.md) | ตรวจความเหมือนกับเรฟแยกจากผู้สร้าง | เทียบภาพเรนเดอร์ Blender และภาพจริงใน Studio ตรวจจุดที่ถอยจากรุ่นก่อน แล้วจัดลำดับสิ่งที่ควรแก้ |
| `blender-builder` | โมเดลใน Blender (low-poly, voxel, organic, skinned) | ทำตาม reference, เช็กความพร้อม, import เข้า Studio |

## เครื่องมือ (18 + Blender 7)

ทุก tool รับ `action`:

| Tool | Actions |
|---|---|
| `studio` | `status` · `list` · `attach` · `detach` · `join` · `name` · `lease` · `release` · `who` |
| `explore` | `overview` · `tree` · `inspect` · `find` · `selection` · `read_script` · `grep` · `raycast` · `region` · `pathfind` · `snapshot` (`deep`: สำเนาที่ restore กลับได้) · `diff` |
| `instance` | `create` · `set` · `delete` · `clone` · `undo` · `redo` · `restore` (ย้อนกลับไปที่ deep snapshot เป็น undo step เดียว) |
| `build` | `align` · `drop` · `pivot` · `group` · `csg` · `weld` · `collision` · `voxels` · `scatter` · `texture` · `lint` |
| `terrain` | `fill` · `replace` · `clear` · `generate` |
| `environment` | `apply` · `inspect` |
| `script` | `write` · `edit` · `revert` · `check` · `lint` · `typecheck` · `install_gaxia` · `sync` · `sync_status` · `sync_release` · `run` |
| `ui` | `build` · `style` · `theme` · `lint` · `inspect` · `export` · `convert` (แปลงหน้า mockup HTML ที่อนุมัติแล้วเป็น ScreenGui พร้อมภาพเทียบหน้าเว็บกับ Studio คุณตรวจบนหน้าเว็บก่อน พอบอกว่าผ่านจึงอัปโหลดรูปและสร้างให้เลยโดยไม่ถามซ้ำ) |
| `animation` | `rig` · `joints` · `create` · `preview` · `stop` · `info` · `publish` |
| `vfx` | `create` · `emit` · `presets` |
| `audio` | `preview` · `create` · `inspect` · `stop` |
| `asset` | `search` · `info` · `insert` · `scan` · `kit_audit` · `upload` · `import` |
| `mesh` | `create` · `edit` · `info` · `restore` · `publish` (ปั้นโมเดลด้วย EditableMesh) |
| `playtest` | `start` · `stop` · `run` · `console` · `input` · `player` · `move` · `walk` · `npc` · `give_tool` · `fire_remote` · `profile` |
| `view` | `screenshot` · `diff` · `camera` · `select` · `highlight` · `marker` · `clear` |
| `design` | `fetch` · `generate` · `sketch` · `list` · `show` |
| `monetize` | `list` · `create` · `update` · `check` · `settings` (dev product, game pass, ขนาด server ผ่าน Open Cloud) |
| `uikit` | `catalog` · `build` · `check` · `retheme` (ชุด UI สำเร็จรูป: เลือก component กับเขียนข้อความ kit ตั้งค่าที่เหลือ แล้วตรวจและซ่อมให้) |

Blender: `blender_scene` · `blender_model` · `blender_material` · `blender_animation` · `blender_view` · `blender_export` · `blender_python`

รายละเอียดทุก action: [skills/orchestrator/references/tools.md](skills/orchestrator/references/tools.md) · ตารางเทียบชื่อ tool เดิม (v6 → v7): [README.md](README.md#upgrading-from-v6)

### Plugin features
- **Auto-connect** เมื่อเปิด Studio (ไม่ต้องคลิก Connect)
- **แผง Gaxia RBX Tools** (ปุ่ม **Gaxia RBX Tools** ที่ Toolbar) → สถานะการเชื่อมต่อ, Pause/Resume, เลือก AI session ที่ควบคุมหน้าต่างนี้ และคำสั่งล่าสุด
- **Undo รองรับ** — ทุก write คือ 1 undo step (`ChangeHistoryService`)
- **แปลงค่าอัตโนมัติ** ตามชนิด property จริง (Color3 จาก hex, UDim2, CFrame, NumberSequence, enum, font, อ้างอิง instance ด้วย path)
- **ตรวจก่อนเขียน** — script ที่ syntax ผิดจะไม่ถูกเขียน, เตือนเมื่อวาง script ในที่ที่มันไม่รัน
- **debug visual** (highlight/marker) ไม่ถูกบันทึกลง place

### ความปลอดภัย
- `script run`, `playtest run`, `script write`/`edit`, `instance create`/`set` และ `ui build` ถูกตรวจก่อนถึง Studio: การเปลี่ยนค่าความปลอดภัย (`HttpEnabled`, `LoadStringEnabled`, `Sandboxed`, `Capabilities`), โค้ดจากนอกเพลส (`require` ด้วย asset id, `loadstring`, `getfenv()[...]`) และการโหลด asset ตอนรัน (`LoadAsset`, `GetObjects`) จะได้ `needs_user_approval` จนกว่าผู้ใช้จะอนุมัติ: ผ่านหน้าต่างถามของ MCP client ถ้ารองรับ elicitation (ปิดได้ด้วย `ROBLOX_MCP_ELICIT=0`) หรือให้ agent ถามในแชตก่อน แล้วส่งซ้ำพร้อม `approve`
- HTTP request, teleport ไป place id ที่เขียนตายตัว และ `ProcessReceipt` ที่มีเจ้าของสองที่ แค่เตือน ไม่บล็อก
- เป็นด่านกันอุบัติเหตุและคำสั่งที่แฝงมา ไม่ใช่ sandbox · เรื่องอื่น (token, `design fetch`, `blender_python`, `asset insert`) ดู [README.md](README.md#security)

## Companion (สำหรับ cloud session, ไม่บังคับ)

Companion เป็นโปรแกรมเล็กๆ บนคอม Windows ที่ทำให้ cloud session (claude.ai, Claude Code on the web) สั่ง Studio ได้แม้บนคอมเครื่องนั้นไม่มี Claude session เปิดอยู่ มันเริ่มเองตอน sign-in เข้า Windows, เปิด broker ในเครื่องค้างไว้, ต่อกับ [cloud server](server/cloud/README.md) และเปิด local server ให้ cloud session แต่ละตัว โดยไม่เปิด port ใดออกสู่ network

cloud session ใช้ Blender บนคอมเครื่องนั้นได้ด้วย และส่งโมเดลเข้า Studio ได้: `blender_export export` กับ `asset import` รับชื่อโมเดลแทน path และตอน import จะอัปโหลดเข้าบัญชี Roblox ของคุณด้วย Open Cloud key ที่ตั้งไว้บนคอม ที่ยังใช้ไม่ได้คือ `blender_scene save`, `blender_material texture`, `blender_view reference` และ `blender_python` (ดู [สิ่งที่ใช้ได้ผ่าน companion](server/cloud/README.md#what-works-through-the-companion))

cloud session เปิด Studio บนคอมเครื่องนั้นเองได้ด้วย: เปิด place ด้วย id, เปิด Baseplate เปล่า หรือเปิดไฟล์ place ที่ส่งมาจากเครื่องของ cloud session เปิดพร้อมกันได้สูงสุด 3 หน้าต่าง นับเฉพาะที่ cloud เปิดเอง หน้าต่างที่คุณเปิดไม่นับ และ cloud ปิดไม่ได้ ส่วนหน้าต่างที่อาจมีงานยังไม่เซฟจะปิดได้หลังคุณยอมให้ทิ้งงานเท่านั้น ดู [Studio windows](server/cloud/README.md#studio-windows)

รันคำสั่งติดตั้งใน PowerShell ที่เปิดจากเมนู Start นอกแอป Claude desktop เท่านั้น ห้ามรันในแท็บ Terminal ของแอป และห้ามให้ Claude รันให้ เพราะโปรแกรมที่แอปเปิดจะเห็น `%LOCALAPPDATA%` และ `HKCU` บางส่วนเป็นสำเนาส่วนตัว companion ที่ติดตั้งจากตรงนั้นจึงอาจไม่ทำงาน:

```powershell
node "<โฟลเดอร์ plugin>\companion\install.mjs" install
```

มันจะ copy โปรแกรมไปไว้ที่ `%USERPROFILE%\.gaxia-rbx-tools\<version>` และเพิ่ม entry เริ่มตอน sign-in ชื่อ `GaxiaRbxCompanion` ใน `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` จากนั้นจับคู่ครั้งเดียว: กด **Connect** ที่แถว **Cloud** บนไอแลนด์ แล้วกด **Get a pairing code** · `status` กับ `stop` ทำตามชื่อ ส่วน `uninstall` จะหยุดโปรแกรม ยกเลิกการจับคู่ แล้วลบ entry กับโฟลเดอร์ · อัปเดต plugin แล้วให้รัน `install` ซ้ำ (`studio status` จะเตือนถ้า companion เก่ากว่า) · log อยู่ที่ `%LOCALAPPDATA%\Roblox-MCP\companion.log`

## โครงสร้างโปรเจกต์

```
gaxia-rbx-tools/
├── README.md / README.th.md
├── SETUP.md                   ← ติดตั้งทีละขั้น
├── CLAUDE.md                  ← คู่มือสำหรับพัฒนา repo นี้
├── AGENTS.md                  ← ชี้ agent tool อื่นไปที่ skill orchestrator
├── .claude-plugin/            ← manifest ของ Claude Code plugin + marketplace
├── .mcp.json                  ← MCP config ของ plugin
├── launch.mjs                 ← ติดตั้ง npm deps ครั้งแรกแล้วรัน server
├── sync-plugin.ps1            ← copy plugin → Studio install folder
├── server/
│   ├── server.mjs             ← MCP server + broker
│   ├── tools.mjs              ← นิยาม 18 tools
│   ├── lib/actions.mjs        ← แปลง (tool, action) → คำสั่ง plugin
│   ├── lib/assets/design.mjs  ← design board (fetch/generate/sketch)
│   └── os-tools.mjs           ← screenshot/input ระดับ OS
├── plugin/
│   ├── src/                   ← โค้ดของ Studio plugin แยกตาม tool (แก้ที่นี่)
│   ├── build.mjs              ← รวม src/ เป็นไฟล์เดียว
│   └── GaxiaRbxTools.lua      ← Roblox Studio plugin ที่ build แล้ว (อย่าแก้ตรงนี้)
├── blender/                   ← Blender MCP server + add-on
├── hooks/                     ← agent board: กระดานกลางให้หลาย session ใน repo เดียวกันจองงานและฝากข้อความ แทนการปลุกกันด้วย SendMessage
├── agents/                    ← 10 subagents
└── skills/                    ← orchestrator, studio-tools, ui-design, modeling, mesh-modeling, animation, audio-vfx, building, scripting, asset-vetting, blender-modeling, roblox-dev, setup
```

## เริ่มต้น

ติดตั้งเป็น Claude Code plugin (แนะนำ):

```
/plugin marketplace add Gaxia-XP/gaxia-rbx-tools
/plugin install gaxia-rbx-tools@gaxia-rbx-tools
```

รีสตาร์ต Claude Code แล้วพิมพ์ `/gaxia-rbx-tools:setup` — หรือติดตั้งเองตาม [SETUP.md](SETUP.md)

หลังติดตั้งเสร็จ เปิด Studio (plugin auto-connect) แล้วเปิด Claude Code ใน project ไหนก็ได้

ตรวจการเชื่อมต่อ:
```
/mcp                          # ใน Claude Code — ควรเห็น plugin:gaxia-rbx-tools:roblox connected
```
หรือสั่ง AI ให้เรียก `studio` action `status` ก็ได้

ถ้าอยากให้ AI gen ภาพ concept ได้ ให้ติดตั้ง Codex CLI (`npm install -g @openai/codex`) แล้วรัน `codex login` ด้วยบัญชี ChatGPT ถ้ามี Antigravity CLI ที่ login แล้ว (`agy login`) ระบบจะใช้แทนเมื่อ Codex ใช้ไม่ได้ (ไม่มีก็ยังหา reference จากเว็บและวาด sketch ได้)

### ตัวอย่างคำสั่ง

- `สร้างเกม obby ง่ายๆ มี 5 ด่าน แล้วลองเล่นดูว่าผ่านได้ไหม`
- `ทำเกม simulator เก็บเหรียญ มีร้านค้าและ leaderboard`
- `ออกแบบเมนูหลักแบบเกม tycoon ดังๆ เสนอมา 2 แบบ แล้วสร้างแบบที่ฉันเลือก`
- `ทำดาบกับโล่แบบ pixel art 16x16 วางบนแท่นโชว์ใน lobby`
- `ทำ rig ให้หุ่นยนต์ตัวนี้ ใส่ท่า idle กับโบกมือ และให้มีเสียง servo ตอนโบกมือ`
- `ใส่ฝนตก ฟ้าร้องพร้อมแสงแฟลช และเสียงเดินบนสะพานไม้`

Orchestrator จะตกลงดีไซน์กับคุณก่อน แล้วแบ่งงานให้ subagent แต่ละตัว — ผลโผล่ใน Studio ทันที
