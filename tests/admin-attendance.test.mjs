// 執行：node --test tests/admin-attendance.test.mjs
// 以 mock fetch 驗證 api/admin-attendance.js：
//   1. 後端讀 attendance_records（不讀舊 attendance 表）
//   2. 員工姓名以 service_role 後端查 employees 補上
//   3. 輸出欄位可被 admin.html 的 renderTable 實際顯示

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function loadHandler() {
  const src = await readFile(path.join(ROOT, 'api', 'admin-attendance.js'), 'utf8');
  const url = 'data:text/javascript;base64,' + Buffer.from(src).toString('base64');
  const mod = await import(url);
  return mod.default;
}

function makeRes() {
  const res = {
    headers: {},
    statusCode: null,
    body: undefined,
    ended: false,
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { this.ended = true; return this; }
  };
  return res;
}

const DUMMY_ENV = {
  ADMIN_PASSWORD: 'test-admin-pw',
  SUPABASE_URL: 'https://mock.supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-role-key'
};

test('管理端讀 attendance_records，並以 service_role 查 employees 補姓名，欄位可被 admin.html 顯示', async () => {
  for (const [k, v] of Object.entries(DUMMY_ENV)) process.env[k] = v;
  const handler = await loadHandler();

  const calls = [];
  const rows = [
    { id: 2, employee_id: 'emp-1', record_type: 'check_out', location: '廚房', timestamp: '2026-12-29T09:30:00.000Z' },
    { id: 1, employee_id: 'emp-2', record_type: 'check_in', location: '外場', timestamp: '2026-12-29T01:00:00.000Z' }
  ];
  const employees = [
    { id: 'emp-1', name: '王小明', line_user_id: 'Uxxx' },
    { id: 'emp-2', name: '陳大華', line_user_id: 'Uyyy' }
  ];
  globalThis.fetch = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    if (String(url).includes('/rest/v1/attendance_records')) {
      return { ok: true, status: 200, json: async () => rows };
    }
    if (String(url).includes('/rest/v1/employees')) {
      return { ok: true, status: 200, json: async () => employees };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  const res = makeRes();
  await handler({ method: 'POST', body: { password: 'test-admin-pw' } }, res);

  assert.equal(res.statusCode, 200);
  // 1. 讀的是 attendance_records，不是舊 attendance 表
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/rest\/v1\/attendance_records\?/);
  assert.ok(!/\/rest\/v1\/attendance(\?|$)/.test(calls[0].url));
  assert.match(calls[0].url, /order=timestamp\.desc/);
  // 2. 以 service_role 後端查 employees
  assert.match(calls[1].url, /\/rest\/v1\/employees\?/);
  assert.match(calls[1].url, /id=in\.\(emp-1,emp-2\)|id=in\.\(emp-2,emp-1\)/);
  for (const c of calls) {
    assert.equal(c.opts.headers.apikey, DUMMY_ENV.SUPABASE_SERVICE_ROLE_KEY);
    assert.equal(c.opts.headers.Authorization, `Bearer ${DUMMY_ENV.SUPABASE_SERVICE_ROLE_KEY}`);
  }
  // 3. 欄位對齊 admin.html
  const recs = res.body.records;
  assert.equal(recs.length, 2);
  assert.equal(recs[0].user_name, '王小明');
  assert.equal(recs[1].user_name, '陳大華');
  assert.equal(recs[0].location, '廚房');
  assert.equal(recs[0].timestamp, '2026-12-29T09:30:00.000Z');
  assert.equal(recs[0].picture, null);
  assert.equal(recs[0].record_type, 'check_out');

  // 實際以 admin.html 的 script 渲染，證明欄位可顯示
  mockSystemTime('2026-12-29T10:00:00.000Z');
  const html = await readFile(path.join(ROOT, 'admin.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const els = {};
  const getEl = (id) => (els[id] ||= { id, value: '', innerHTML: '', textContent: '', style: {}, }
    );
  const sandbox = {
    console,
    Date,
    URL: { createObjectURL: () => '' },
    Blob: class {},
    document: {
      getElementById: getEl,
      createElement: () => ({ style: {}, appendChild() {}, click() {} })
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(script, sandbox);
  vm.runInContext('allRecords = __records', Object.assign(sandbox, { __records: recs }));
  els.filterDate.value = '2026-12-29';
  vm.runInContext('updateStats(); updateLocationFilter(); renderTable();', sandbox);
  const bodyHtml = els.tableBody.innerHTML;
  assert.match(bodyHtml, /王小明/);
  assert.match(bodyHtml, /陳大華/);
  assert.match(bodyHtml, /📍 廚房/);
  assert.match(bodyHtml, /📍 外場/);
  assert.match(els.statTotal.innerHTML, /2/);
  assert.match(els.filterLoc.innerHTML, /廚房/);
});

test('密碼錯誤回 401 且不呼叫 Supabase', async () => {
  for (const [k, v] of Object.entries(DUMMY_ENV)) process.env[k] = v;
  const handler = await loadHandler();
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error('should not fetch'); };
  const res = makeRes();
  await handler({ method: 'POST', body: { password: 'wrong' } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(called, false);
});

test('attendance_records 讀取失敗回 500', async () => {
  for (const [k, v] of Object.entries(DUMMY_ENV)) process.env[k] = v;
  const handler = await loadHandler();
  globalThis.fetch = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const res = makeRes();
  await handler({ method: 'POST', body: { password: 'test-admin-pw' } }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, '資料讀取失敗');
});

function mockSystemTime(iso) {
  const fixed = new Date(iso);
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...args) { super(...(args.length ? args : [fixed.getTime()])); }
    static now() { return fixed.getTime(); }
  };
}
