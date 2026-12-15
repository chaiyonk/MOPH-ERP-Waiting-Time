# MOPH-ERP Waiting Time Dashboard

เว็บแอปพลิเคชันสำหรับ **ดึงข้อมูล ตรวจสอบความถูกต้อง และส่งข้อมูลระยะเวลารอคอยของแต่ละ Clinic รอบเช้า (08:00–16:00) เข้าสู่ระบบ MOPH-ERP** โดยเชื่อมต่อฐานข้อมูล MariaDB ของระบบ HIS และทำงานแบบ Offline-Ready ภายในเครือข่ายโรงพยาบาล

## ความสามารถหลัก
1. **Dashboard & ดึงข้อมูล (Extract & Monitor)**
   - เลือกวันที่จากปฏิทินร่วมกันทั้งระบบ (Default = วันปัจจุบันตามเวลาประเทศไทย)
   - Switch Button แยกตามจุดบริการ (`SCR พยาบาลซักประวัติ`, `PE พบแพทย์`, `LAB ห้องปฏิบัติการ`, `XRAY รังสี`, `DRUG รับยา`) พร้อมปุ่ม **ดึงทั้งหมด (Run All)**
   - บันทึกเข้าตาราง `visit_timestamp` ภายใต้ Transaction (ล้างเฉพาะ `stage_code` และวันที่นั้นก่อน `INSERT` เพื่อป้องกันข้อมูลซ้ำ)
   - แสดงสรุปจำนวน VN, เวลารอคอยเฉลี่ย/ต่ำสุด/สูงสุด, รายการเวลาผิดปกติ (`NULL` หรือติดลบ) แยกตาม `clinic_code` และ `stage_code` พร้อมกราฟและตารางข้อมูลดิบ
2. **ตั้งค่า & แก้ไข SQL Query (Query Editor)**
   - แก้ไข SQL ของแต่ละจุดบริการ ปรับใช้ได้กับโครงสร้าง HIS ของแต่ละโรงพยาบาล
   - ปุ่ม **Preview (LIMIT 10)**, **Save Query** และ **Reset Default** พร้อมระบบกรองคำสั่ง SQL อันตราย
3. **เชื่อมต่อฐานข้อมูล MariaDB**
   - ตั้งค่า `Host`, `Port`, `Database`, `Username`, `Password`, `Charset`, `Collation`, `Connection Pool` และ `Timeout`
   - รองรับ **Test Connection** และ **Hot-Reload Pool** โดยไม่ต้องรีสตาร์ท Container (เข้ารหัสรหัสผ่านด้วย AES-256-GCM และไม่ส่งกลับใน plain text)
4. **ส่งข้อมูล MOPH-ERP (Auto-Submit Runner)**
   - แก้ไข API Base URL, Endpoint Path (`{date}`) และ Timeout ได้จากหน้าเว็บ
   - แสดงยอดข้อมูลก่อนส่ง, ผลลัพธ์ HTTP Status / Response / เวลาที่ใช้ และประวัติการส่งย้อนหลัง

---

## การติดตั้งและใช้งานด้วย Docker Compose (สำหรับทุกโรงพยาบาล)

### 1. ตรวจสอบ Port ที่ว่างบน Server
```bash
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
sudo ss -tulpn | grep LISTEN
```

### 2. โคลนโปรเจกต์และตั้งค่า `.env`
```bash
git clone https://github.com/chaiyonk/MOPH-ERP-Waiting-Time.git
cd MOPH-ERP-Waiting-Time
cp .env.example .env
nano .env
```

ค่าสำคัญที่ควรตั้งใน `.env`:
- `HOST_PORT` — พอร์ตที่ว่างบน Server ของโรงพยาบาล (เช่น `3080`)
- `ADMIN_USERNAME` และ `ADMIN_PASSWORD` — **แนะนำให้ตั้งรหัสผ่านที่ปลอดภัย** เพื่อเปิดระบบ Login ป้องกันผู้ไม่ได้รับอนุญาต
- `CONFIG_SECRET` — สร้างคีย์สุ่มด้วย `openssl rand -hex 32`
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_CHARSET`, `DB_COLLATION`
- `MOPH_ERP_BASE_URL` — URL ของ MOPH-ERP Auto-Submit Service ในโรงพยาบาล

### 3. สร้างโฟลเดอร์เก็บข้อมูล Persistent และสั่งรัน
```bash
mkdir -p data
sudo chown -R 1000:1000 data
docker compose up -d --build
```

ตรวจสอบสถานะ:
```bash
docker ps --filter "name=moph-erp-waiting-dashboard"
curl -s http://127.0.0.1:<HOST_PORT>/api/health
```

---

## แนะนำการสร้าง User MariaDB แบบ Least Privilege (ไม่ควรใช้ `root`)
```sql
CREATE USER IF NOT EXISTS 'moph_erp'@'<APP_SERVER_IP>' IDENTIFIED BY 'StrongPasswordHere!';
GRANT SELECT ON hi.* TO 'moph_erp'@'<APP_SERVER_IP>';
GRANT INSERT, DELETE, UPDATE ON hi.visit_timestamp TO 'moph_erp'@'<APP_SERVER_IP>';
FLUSH PRIVILEGES;
```

## มาตรการความปลอดภัย
อ่านรายละเอียดเพิ่มเติมและแนวทางการ Deploy อย่างปลอดภัยใน [SECURITY.md](SECURITY.md)
