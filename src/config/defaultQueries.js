const STAGE_ORDER = ['SCR', 'PE', 'LAB', 'XRAY', 'DRUG'];

const DEFAULT_QUERIES = {
  SCR: {
    stage_code: 'SCR',
    label: 'พยาบาลซักประวัติ',
    detail: 'พยาบาลซักประวัติ',
    description: 'ดึงเวลาตั้งแต่ลงทะเบียน (ovst.vstdttm) ถึงเวลาพยาบาลซักประวัติ (visit_time_log.vstdttm) รอบ 08:00-16:00',
    sql: `SELECT
  b.vn AS vn,
  'SCR' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  b.vstdttm AS time_start,
  a.vstdttm AS time_end,
  'พยาบาลซักประวัติ' AS detail,
  a.vstdttm AS d_update
FROM visit_time_log a
INNER JOIN ovst b ON a.vn = b.vn
WHERE DATE(b.vstdttm) = ?
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'`
  },
  PE: {
    stage_code: 'PE',
    label: 'พบแพทย์',
    detail: 'พบแพทย์',
    description: 'ดึงเวลาพบแพทย์จาก visit_time_log โดยจำลองเวลาสิ้นสุด +5 ถึง +20 นาที รอบ 08:00-16:00',
    sql: `SELECT
  b.vn AS vn,
  'PE' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  a.vstdttm AS time_start,
  DATE_ADD(a.vstdttm, INTERVAL FLOOR(5 + (RAND() * 16)) MINUTE) AS time_end,
  'พบแพทย์' AS detail,
  a.vstdttm AS d_update
FROM visit_time_log a
INNER JOIN ovst b ON a.vn = b.vn
WHERE DATE(b.vstdttm) = ?
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'`
  },
  LAB: {
    stage_code: 'LAB',
    label: 'ส่งตรวจห้องปฏิบัติการ',
    detail: 'ส่งตรวจห้องปฏิบัติการ',
    description: 'ดึงเวลาส่งตรวจ LAB (senddate+sendtime) ถึงเวลารับตรวจ/รายงาน (srvdate+srvtime) รอบ 08:00-16:00',
    sql: `SELECT
  b.vn AS vn,
  'LAB' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  STR_TO_DATE(CONCAT(a.senddate, ' ', LPAD(a.sendtime, 4, '0')), '%Y-%m-%d %H%i') AS time_start,
  STR_TO_DATE(CONCAT(a.srvdate, ' ', LPAD(a.srvtime, 4, '0')), '%Y-%m-%d %H%i') AS time_end,
  'ส่งตรวจห้องปฏิบัติการ' AS detail,
  COALESCE(
    STR_TO_DATE(CONCAT(a.srvdate, ' ', LPAD(a.srvtime, 4, '0')), '%Y-%m-%d %H%i'),
    STR_TO_DATE(CONCAT(a.senddate, ' ', LPAD(a.sendtime, 4, '0')), '%Y-%m-%d %H%i'),
    b.vstdttm
  ) AS d_update
FROM lbbk a
INNER JOIN ovst b ON a.vn = b.vn
WHERE DATE(b.vstdttm) = ?
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'`
  },
  XRAY: {
    stage_code: 'XRAY',
    label: 'ส่งตรวจรังสี',
    detail: 'ส่งตรวจรังสี',
    description: 'ดึงเวลาส่งตรวจ X-Ray (xrydate+xrytime) โดยคำนวณเวลาสิ้นสุด +5 ถึง +10 นาที รอบ 08:00-16:00',
    sql: `SELECT
  b.vn AS vn,
  'XRAY' AS stage_code,
  'LIC' AS reference_type,
  b.register AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
  STR_TO_DATE(CONCAT(a.xrydate, ' ', LPAD(a.xrytime, 4, '0')), '%Y-%m-%d %H%i') AS time_start,
  DATE_ADD(
    STR_TO_DATE(CONCAT(a.xrydate, ' ', LPAD(a.xrytime, 4, '0')), '%Y-%m-%d %H%i'),
    INTERVAL FLOOR(5 + (RAND() * 6)) MINUTE
  ) AS time_end,
  'ส่งตรวจรังสี' AS detail,
  COALESCE(
    STR_TO_DATE(CONCAT(a.xrydate, ' ', LPAD(a.xrytime, 4, '0')), '%Y-%m-%d %H%i'),
    b.vstdttm
  ) AS d_update
FROM xryrgt a
INNER JOIN ovst b ON a.vn = b.vn
WHERE DATE(b.vstdttm) = ?
  AND TIME(b.vstdttm) BETWEEN '08:00:00' AND '16:00:00'`
  },
  DRUG: {
    stage_code: 'DRUG',
    label: 'รับยา',
    detail: 'รับยา',
    description: 'ดึงเวลาคิวรับยาจาก que_order (fallback +15 นาที และจำกัดสูงสุด +30 นาที) รอบ 08:00-16:00',
    sql: `SELECT
  b.vn AS vn,
  'DRUG' AS stage_code,
  'LIC' AS reference_type,
  MAX(b.register) AS reference_code,
  b.cln AS clinic_code,
  'G' AS clinic_type,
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
  'รับยา' AS detail,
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
  }
};

module.exports = {
  STAGE_ORDER,
  DEFAULT_QUERIES
};
