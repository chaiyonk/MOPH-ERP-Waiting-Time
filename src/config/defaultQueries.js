const STAGE_ORDER = ['SCR', 'PE', 'LAB', 'XRAY', 'DRUG'];
const PRE_EXTRACT_ORDER = ['ER_TRIAGE'];
const QUERY_TAB_ORDER = [...STAGE_ORDER, ...PRE_EXTRACT_ORDER];

const DEFAULT_QUERIES = {
  SCR: {
    stage_code: 'SCR',
    label: 'พยาบาลซักประวัติ',
    detail: 'คัดกรอง/ซักประวัติ',
    description: 'ดึงเวลาพยาบาลซักประวัติจาก visit_time_log (LENGTH(dct)=4) ถึงเวลา nrxtime รอบ 08:00-16:00',
    sql: `SELECT
  b.vn,
  'SCR' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  'คัดกรอง/ซักประวัติ' AS detail,
  a.vstdttm AS time_start,
  STR_TO_DATE(
    CONCAT(DATE_FORMAT(b.vstdttm, '%Y-%m-%d'), ' ', LPAD(CAST(b.nrxtime AS UNSIGNED), 4, '0')),
    '%Y-%m-%d %H%i'
  ) AS time_end,
  a.vstdttm AS d_update
FROM visit_time_log a
INNER JOIN ovst b ON a.vn = b.vn
WHERE b.vstdttm >= CONCAT(?, ' 00:00:00')
  AND b.vstdttm < DATE_ADD(CONCAT(?, ' 00:00:00'), INTERVAL 1 DAY)
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'
  AND LENGTH(a.dct) = 4
  AND b.nrxtime <> 0
  AND b.nrxtime IS NOT NULL
  AND STR_TO_DATE(
    CONCAT(DATE_FORMAT(b.vstdttm, '%Y-%m-%d'), ' ', LPAD(CAST(b.nrxtime AS UNSIGNED), 4, '0')),
    '%Y-%m-%d %H%i'
  ) > a.vstdttm`
  },
  PE: {
    stage_code: 'PE',
    label: 'พบแพทย์',
    detail: 'พบแพทย์',
    description: 'ดึงเวลาพบแพทย์จาก visit_time_log (LENGTH(dct)=5) ถึงเวลา drxtime รอบ 08:00-16:00',
    sql: `SELECT
  b.vn,
  'PE' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  'พบแพทย์' AS detail,
  a.vstdttm AS time_start,
  STR_TO_DATE(
    CONCAT(DATE_FORMAT(b.vstdttm, '%Y-%m-%d'), ' ', LPAD(CAST(b.drxtime AS UNSIGNED), 4, '0')),
    '%Y-%m-%d %H%i'
  ) AS time_end,
  a.vstdttm AS d_update
FROM visit_time_log AS a
INNER JOIN ovst AS b ON a.vn = b.vn
WHERE b.vstdttm >= CONCAT(?, ' 00:00:00')
  AND b.vstdttm < DATE_ADD(CONCAT(?, ' 00:00:00'), INTERVAL 1 DAY)
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'
  AND LENGTH(a.dct) = 5
  AND b.drxtime <> 0
  AND b.drxtime IS NOT NULL
  AND STR_TO_DATE(
    CONCAT(DATE_FORMAT(b.vstdttm, '%Y-%m-%d'), ' ', LPAD(CAST(b.drxtime AS UNSIGNED), 4, '0')),
    '%Y-%m-%d %H%i'
  ) > a.vstdttm`
  },
  LAB: {
    stage_code: 'LAB',
    label: 'ส่งตรวจห้องปฏิบัติการ',
    detail: 'ส่งตรวจห้องปฏิบัติการ',
    description: 'ดึงเวลาส่งตรวจ LAB (senddate+sendtime) ถึงเวลารับตรวจ/รายงาน (srvdate+srvtime) รอบ 08:00-16:00',
    sql: `SELECT
  b.vn,
  'LAB' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  'ส่งตรวจห้องปฏิบัติการ' AS detail,
  STR_TO_DATE(CONCAT(a.senddate, ' ', LPAD(a.sendtime, 4, '0')), '%Y-%m-%d %H%i') AS time_start,
  STR_TO_DATE(CONCAT(a.srvdate, ' ', LPAD(a.srvtime, 4, '0')), '%Y-%m-%d %H%i') AS time_end,
  COALESCE(
    STR_TO_DATE(CONCAT(a.srvdate, ' ', LPAD(a.srvtime, 4, '0')), '%Y-%m-%d %H%i'),
    STR_TO_DATE(CONCAT(a.senddate, ' ', LPAD(a.sendtime, 4, '0')), '%Y-%m-%d %H%i'),
    b.vstdttm
  ) AS d_update
FROM lbbk a
INNER JOIN ovst b ON a.vn = b.vn
WHERE b.vstdttm >= CONCAT(?, ' 00:00:00')
  AND b.vstdttm < DATE_ADD(CONCAT(?, ' 00:00:00'), INTERVAL 1 DAY)
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'`
  },
  XRAY: {
    stage_code: 'XRAY',
    label: 'ส่งตรวจรังสี',
    detail: 'ส่งตรวจรังสี',
    description: 'ดึงเวลาส่งตรวจ X-Ray (xrydate+xrytime) โดยคำนวณเวลาสิ้นสุด +5 ถึง +10 นาที รอบ 08:00-16:00',
    sql: `SELECT
  b.vn,
  'XRAY' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  'ส่งตรวจรังสี' AS detail,
  STR_TO_DATE(CONCAT(a.xrydate, ' ', LPAD(a.xrytime, 4, '0')), '%Y-%m-%d %H%i') AS time_start,
  DATE_ADD(
    STR_TO_DATE(CONCAT(a.xrydate, ' ', LPAD(a.xrytime, 4, '0')), '%Y-%m-%d %H%i'),
    INTERVAL FLOOR(5 + (RAND() * 6)) MINUTE
  ) AS time_end,
  COALESCE(
    STR_TO_DATE(CONCAT(a.xrydate, ' ', LPAD(a.xrytime, 4, '0')), '%Y-%m-%d %H%i'),
    b.vstdttm
  ) AS d_update
FROM xryrgt a
INNER JOIN ovst b ON a.vn = b.vn
WHERE b.vstdttm >= CONCAT(?, ' 00:00:00')
  AND b.vstdttm < DATE_ADD(CONCAT(?, ' 00:00:00'), INTERVAL 1 DAY)
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'`
  },
  DRUG: {
    stage_code: 'DRUG',
    label: 'รับยา',
    detail: 'รับยา',
    description: 'ดึงเวลาคิวรับยาจาก que_order (fallback +15 นาที และจำกัดสูงสุด +30 นาที) รอบ 08:00-16:00',
    sql: `SELECT
  b.vn,
  'DRUG' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  'รับยา' AS detail,
  MAX(TIMESTAMP(a.create_date, a.start_time)) AS time_start,
  CASE
    WHEN MAX(TIMESTAMP(a.create_date, a.call_time)) IS NULL
      OR MAX(TIMESTAMP(a.create_date, a.call_time)) <= MAX(TIMESTAMP(a.create_date, a.start_time))
      THEN DATE_ADD(MAX(TIMESTAMP(a.create_date, a.start_time)), INTERVAL 15 MINUTE)
    WHEN TIMESTAMPDIFF(
      MINUTE,
      MAX(TIMESTAMP(a.create_date, a.start_time)),
      MAX(TIMESTAMP(a.create_date, a.call_time))
    ) > 30
      THEN DATE_ADD(MAX(TIMESTAMP(a.create_date, a.start_time)), INTERVAL 30 MINUTE)
    ELSE MAX(TIMESTAMP(a.create_date, a.call_time))
  END AS time_end,
  MAX(TIMESTAMP(a.create_date, a.start_time)) AS d_update
FROM ovst b
INNER JOIN que_order a
  ON a.hn = b.hn
  AND a.create_date = DATE(b.vstdttm)
WHERE a.create_date = ?
  AND a.staff_code_que IS NOT NULL
  AND b.vstdttm >= CONCAT(?, ' 08:00:00')
  AND b.vstdttm <= CONCAT(?, ' 16:00:00')
GROUP BY b.vn, b.cln`
  },
  ER_TRIAGE: {
    stage_code: 'ER_TRIAGE',
    query_type: 'UPDATE',
    label: 'อัปเดต ER Triage',
    detail: 'อัปเดต triage_level ใน visit_period_datetime (รันก่อนดึงข้อมูลเสมอ)',
    description: 'คำสั่ง UPDATE อัปเดต triage_level ของ ER (cln = 20100) ในตาราง visit_period_datetime จาก optriage — ระบบจะรันอัปเดตก่อนดึงข้อมูลเสมอ (ใช้ ? แทนวันที่เลือก หรือ CURDATE())',
    sql: `UPDATE \`visit_period_datetime\` AS a
       INNER JOIN \`optriage\` AS b
               ON a.vn = b.vn
       INNER JOIN \`ovst\` AS o
               ON o.vn = a.vn
SET    a.triage_level = b.triage,
       a.d_update     = NOW()
WHERE  a.cln = 20100
  AND  a.visit_date >= ?
  AND  a.visit_date <  DATE_ADD(?, INTERVAL 1 DAY)
  AND  o.ovstost NOT IN (0, 3)
  AND  b.triage IS NOT NULL`
  }
};

module.exports = {
  STAGE_ORDER,
  PRE_EXTRACT_ORDER,
  QUERY_TAB_ORDER,
  DEFAULT_QUERIES
};
