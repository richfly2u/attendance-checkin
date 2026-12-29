// api/admin-attendance.js — Vercel Serverless Function
// 驗證管理密碼後，以 service_role key 讀取 Supabase 打卡資料
// 唯一正式表為 attendance_records；員工姓名由後端以 service_role 查 employees 補上
// 密碼僅存在於環境變數 ADMIN_PASSWORD，不寫入 log

import { createHash, timingSafeEqual } from 'node:crypto';

const SB_HEADERS = (key) => ({
  'apikey': key,
  'Authorization': `Bearer ${key}`
});

function passwordMatches(input, expected) {
  const a = createHash('sha256').update(String(input)).digest();
  const b = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(a, b);
}

// PostgREST in.(...) 清單值以雙引號包覆，並跳脫反斜線與雙引號，
// 避免 employee_id 含逗號、括號、引號等字元破壞查詢語法
function toInListValue(id) {
  return `"${String(id).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!ADMIN_PASSWORD || !SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).json({ error: '伺服器環境變數未設定' });
  }

  const { password } = req.body || {};
  if (typeof password !== 'string' || !passwordMatches(password, ADMIN_PASSWORD)) {
    return res.status(401).json({ error: '密碼錯誤' });
  }

  try {
    const headers = SB_HEADERS(SUPABASE_KEY);

    const recordsRes = await fetch(
      `${SUPABASE_URL}/rest/v1/attendance_records?select=*&order=timestamp.desc&limit=500`,
      { headers }
    );
    if (!recordsRes.ok) {
      throw new Error(`Supabase 回應 ${recordsRes.status}`);
    }
    const rows = await recordsRes.json();

    // 以 service_role 查 employees 取得姓名與頭像，前端不直讀 employees
    // employee_id 去重並濾除 null / undefined / 空字串 / 純空白
    const empIds = [...new Set(
      rows
        .map(r => r.employee_id)
        .filter(id => id !== null && id !== undefined && String(id).trim() !== '')
        .map(String)
    )];
    const empMap = new Map();
    // 空清單時不查 employees
    if (empIds.length > 0) {
      const inList = empIds.map(id => encodeURIComponent(toInListValue(id))).join(',');
      const empRes = await fetch(
        `${SUPABASE_URL}/rest/v1/employees?select=id,name,picture&id=in.(${inList})`,
        { headers }
      );
      if (!empRes.ok) {
        // 第二次查詢失敗：明確回 500，訊息與 attendance_records 失敗區分
        console.error('讀取員工資料失敗:', `Supabase employees 回應 ${empRes.status}`);
        return res.status(500).json({ error: '員工資料讀取失敗' });
      }
      const employees = await empRes.json();
      for (const emp of employees) {
        empMap.set(String(emp.id), emp);
      }
    }

    // 輸出欄位對齊 admin.html：user_name / picture / location / timestamp
    const records = rows.map(r => {
      const emp = empMap.get(String(r.employee_id));
      return {
        id: r.id,
        employee_id: r.employee_id,
        user_name: emp?.name ?? '未知員工',
        picture: emp?.picture ?? null,
        location: r.location ?? null,
        timestamp: r.timestamp,
        record_type: r.record_type
      };
    });

    return res.status(200).json({ records });
  } catch (err) {
    console.error('讀取打卡資料失敗:', err.message);
    return res.status(500).json({ error: '資料讀取失敗' });
  }
}
