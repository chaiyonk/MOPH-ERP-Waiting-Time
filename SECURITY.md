# Security Policy & Hospital Deployment Hardening

เอกสารนี้สรุปมาตรการความปลอดภัยที่มีในโปรเจกต์ และข้อแนะนำสำหรับฝ่าย IT ของโรงพยาบาลก่อนนำไปใช้งานจริง

## มาตรการความปลอดภัยที่มีในระบบ
1. **Authentication & Session Security**
   - เมื่อกำหนด `ADMIN_PASSWORD` ใน `.env` ระบบจะบังคับ Login สำหรับทุก API (ยกเว้น `/api/health` และ `/api/auth/*`)
   - ใช้ Signed Session Cookie (`HMAC-SHA256`, `HttpOnly`, `SameSite=Strict`) และเทียบ credentials ด้วย `crypto.timingSafeEqual`
   - มี Rate Limiting บน `/api/auth/login` (สูงสุด 10 ครั้ง / 15 นาทีต่อ IP) และทุก `/api/*` endpoint
2. **Credential & Secret Protection**
   - รหัสผ่านฐานข้อมูลถูกเข้ารหัสด้วย `AES-256-GCM` ก่อนจัดเก็บใน `/app/data/db-config.json` (สิทธิ์ไฟล์ `0600`) และไม่ถูกส่งกลับไปยัง Frontend
   - หากไม่ได้ตั้ง `CONFIG_SECRET` ระบบจะสุ่มสร้างคีย์ 32-byte เก็บใน `/app/data/.secret.key` (สิทธิ์ `0600`) แทนการใช้คีย์ตายตัวในซอร์สโค้ด
   - ไฟล์ `.env` และโฟลเดอร์ `data/` ถูกกันไว้ใน `.gitignore` และ `.dockerignore`
3. **SQL & SSRF Protection**
   - Query Editor อนุญาตเฉพาะคำสั่ง `SELECT` / `WITH` แบบ single statement เท่านั้น และบล็อกคำสั่งอันตราย (`DROP`, `TRUNCATE`, `ALTER`, `DELETE`, `UPDATE`, `INSERT`, `INTO OUTFILE`, `LOAD_FILE`, `SLEEP`, `INFORMATION_SCHEMA`, `MYSQL.USER`, stacked `;`)
   - MOPH-ERP URL ตรวจสอบโปรโตคอล (`http`/`https`), บล็อก Link-Local / Cloud Metadata (`169.254.x.x`, `0.0.0.0`), ปิดการตาม redirect อัตโนมัติ (`redirect: 'manual'`) และรองรับการจำกัด Host ผ่าน `MOPH_ERP_ALLOWED_HOSTS`
4. **HTTP Security Headers & Container Hardening**
   - ปิด `X-Powered-By`, ปิด Cross-Origin CORS เป็นค่าเริ่มต้น (เปิดเฉพาะโดเมนใน `CORS_ORIGINS`), ตั้งค่า `CSP`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`
   - Container รันด้วย non-root user (`node`), `read_only: true`, `cap_drop: [ALL]`, `no-new-privileges:true`

## Checklist ก่อนใช้งานจริงในโรงพยาบาล
- [ ] **ตั้ง `ADMIN_PASSWORD` ที่คาดเดายาก** ใน `.env` ทุกครั้ง
- [ ] **สร้าง `CONFIG_SECRET`** ด้วย `openssl rand -hex 32`
- [ ] **ไม่ใช้ `root` ของ MariaDB** — สร้าง User เฉพาะที่มีสิทธิ์ `SELECT` และ `INSERT/DELETE/UPDATE` เฉพาะตาราง `visit_timestamp`
- [ ] **จำกัดการเข้าถึงเครือข่าย** ด้วย Firewall ให้อนุญาตเฉพาะ VLAN / IP ของเจ้าหน้าที่ที่เกี่ยวข้อง (ไม่เปิดพอร์ตออกอินเทอร์เน็ตโดยตรง)
- [ ] **ใช้ Reverse Proxy + HTTPS** (เช่น Nginx / Caddy) พร้อมตั้ง `TRUST_PROXY=true` และ `COOKIE_SECURE=true` ใน `.env`
- [ ] **ตั้ง `MOPH_ERP_ALLOWED_HOSTS`** เป็น IP/Hostname ของเครื่อง MOPH-ERP จริงในโรงพยาบาล
- [ ] **ตรวจสอบข้อมูล PDPA** — ห้ามนำไฟล์ในโฟลเดอร์ `data/` หรือ `.env` ขึ้น Git repository สาธารณะ
