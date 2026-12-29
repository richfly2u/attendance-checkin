-- 2026-12-29: 收緊打卡資料的 anon 存取權限
-- 執行前確認：
--   1. 部署平台已設定 ADMIN_PASSWORD
--   2. 部署平台已設定 SUPABASE_SERVICE_ROLE_KEY（service_role key，非 anon key）
-- 後端 api/admin-attendance.js 與 api/checkin.js 以 service_role 繞過 RLS。
-- 此檔案僅新增，未對生產資料庫執行。

BEGIN;

-- admin.html 後端改讀的舊表：移除 anon 公開讀取與寫入
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "allow_select" ON public.attendance;
DROP POLICY IF EXISTS "allow_insert" ON public.attendance;

-- 實際打卡寫入的表：移除 anon 公開 INSERT（改由 api/checkin.js 的 service_role 寫入）
-- 註：SELECT 政策暫留，因 index.html 仍需查詢最新打卡狀態判斷按鈕；列為後續待處理。
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow public insert attendance" ON public.attendance_records;

COMMIT;
