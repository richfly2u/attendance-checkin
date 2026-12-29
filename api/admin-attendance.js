// api/admin-attendance.js — Vercel Serverless Function
// 驗證管理密碼後，以 service_role key 讀取 Supabase 打卡資料
// 密碼僅存在於環境變數 ADMIN_PASSWORD，不寫入 log

import { createHash, timingSafeEqual } from 'node:crypto';

function passwordMatches(input, expected) {
  const a = createHash('sha256').update(String(input)).digest();
  const b = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(a, b);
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
    const response = await fetch(
      `${SUPABASE_URL}/rest/v1/attendance?order=timestamp.desc&limit=500`,
      {
        headers: {
          'apikey': SUPABASE_KEY,
          'Authorization': `Bearer ${SUPABASE_KEY}`
        }
      }
    );

    if (!response.ok) {
      throw new Error(`Supabase 回應 ${response.status}`);
    }

    const records = await response.json();
    return res.status(200).json({ records });
  } catch (err) {
    console.error('讀取打卡資料失敗:', err.message);
    return res.status(500).json({ error: '資料讀取失敗' });
  }
}
