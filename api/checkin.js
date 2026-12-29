// api/checkin.js — Vercel Serverless Function
// 接收打卡資料並以 service_role key 寫入 Supabase（繞過 RLS）

export default async function handler(req, res) {
  // CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { employeeId, recordType, location, timestamp } = req.body || {};

  if (!employeeId || !recordType) {
    return res.status(400).json({ error: '缺少必要欄位' });
  }
  if (recordType !== 'check_in' && recordType !== 'check_out') {
    return res.status(400).json({ error: 'recordType 不合法' });
  }

  const SUPABASE_URL = process.env.SUPABASE_URL;
  const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    return res.status(500).json({ error: 'Supabase 環境變數未設定' });
  }

  try {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/attendance_records`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Prefer': 'return=minimal'
      },
      body: JSON.stringify({
        employee_id: employeeId,
        record_type: recordType,
        location: location ?? null,
        timestamp: timestamp || new Date().toISOString()
      })
    });

    if (!response.ok) {
      const err = await response.text();
      throw new Error(err);
    }

    return res.status(200).json({ success: true, message: '打卡成功' });

  } catch (err) {
    console.error('Supabase 寫入失敗:', err.message);
    return res.status(500).json({ error: '資料儲存失敗' });
  }
}
