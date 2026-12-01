'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

let clock = new Date('2026-03-10T02:00:00Z'); // 09:00 WIB
function start() {
  const db = openDb(':memory:');
  const app = createApp({ db, now: () => clock });
  return new Promise((resolve) => {
    const server = app.listen(0, () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/api` }));
  });
}
async function call(base, token, method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

test('alur lengkap: setup, kasir jualan, tutup kasir, laporan pemilik', async (t) => {
  const { server, base } = await start();
  t.after(() => server.close());

  const st = await call(base, null, 'GET', '/status');
  assert.equal(st.data.needsSetup, true);

  const setup = await call(base, null, 'POST', '/setup', { shopName: 'Es Teh Uji', name: 'Bos', pin: '1234', sampleMenu: true });
  assert.equal(setup.status, 200);
  const owner = setup.data.token;
  assert.equal((await call(base, null, 'POST', '/setup', { name: 'X', pin: '1111' })).status, 400);

  const k = await call(base, owner, 'POST', '/users', { name: 'Andi', pin: '5555' });
  assert.equal(k.status, 201);
  assert.equal((await call(base, null, 'POST', '/login', { userId: k.data.id, pin: '0000' })).status, 401);
  const login = await call(base, null, 'POST', '/login', { userId: k.data.id, pin: '5555' });
  assert.equal(login.status, 200);
  const kasir = login.data.token;

  // kasir tidak boleh lihat laporan / ubah menu
  assert.equal((await call(base, kasir, 'GET', '/reports/summary')).status, 403);
  assert.equal((await call(base, kasir, 'POST', '/products', { name: 'X', price: 1 })).status, 403);

  const products = (await call(base, kasir, 'GET', '/products')).data;
  const original = products.find((p) => p.name === 'Es Teh Original'); // 3000
  const leci = products.find((p) => p.name === 'Es Teh Leci'); // 7000

  // harga diambil dari server, bukan dari klien
  const t1 = await call(base, kasir, 'POST', '/transactions', {
    items: [{ productId: original.id, qty: 2, price: 1 }, { productId: leci.id, qty: 1 }], paymentMethod: 'tunai', cashReceived: 20000,
  });
  assert.equal(t1.status, 201);
  assert.equal(t1.data.total, 13000);
  assert.equal(t1.data.item_count, 3);
  assert.equal(t1.data.local_date, '2026-03-10');
  assert.equal(t1.data.local_time, '09:00:00');
  assert.match(t1.data.code, /^TRX-20260310-001$/);

  assert.equal((await call(base, kasir, 'POST', '/transactions', { items: [{ productId: leci.id, qty: 1 }], paymentMethod: 'tunai', cashReceived: 5000 })).status, 400);
  assert.equal((await call(base, kasir, 'POST', '/transactions', { items: [], paymentMethod: 'tunai' })).status, 400);

  const t2 = await call(base, kasir, 'POST', '/transactions', { items: [{ productId: leci.id, qty: 2 }], paymentMethod: 'qris' });
  assert.equal(t2.data.total, 14000);
  const t3 = await call(base, kasir, 'POST', '/transactions', { items: [{ productId: original.id, qty: 1 }], paymentMethod: 'tunai' });
  assert.equal(t3.data.cash_received, 3000);

  // kasir membatalkan transaksi dengan alasan
  assert.equal((await call(base, kasir, 'POST', `/transactions/${t3.data.id}/void`, {})).status, 400);
  const v = await call(base, kasir, 'POST', `/transactions/${t3.data.id}/void`, { reason: 'salah input' });
  assert.equal(v.data.status, 'void');

  // tutup kasir: tunai seharusnya 13000, disetor 12000 -> kurang 1000
  const shift = (await call(base, kasir, 'GET', '/shift')).data;
  assert.equal(shift.open.cash, 13000);
  assert.equal(shift.open.qris, 14000);
  const c = await call(base, kasir, 'POST', '/closings', { actualCash: 12000 });
  assert.equal(c.status, 201);
  assert.equal(c.data.difference, -1000);
  assert.equal((await call(base, kasir, 'POST', '/closings', { actualCash: 0 })).status, 400);
  assert.equal((await call(base, kasir, 'POST', `/transactions/${t1.data.id}/void`, { reason: 'x' })).status, 403);

  // hari berikutnya & bulan berikutnya
  clock = new Date('2026-03-11T10:30:00Z');
  await call(base, kasir, 'POST', '/transactions', { items: [{ productId: leci.id, qty: 3 }], paymentMethod: 'transfer' });
  clock = new Date('2026-04-01T01:00:00Z');
  await call(base, kasir, 'POST', '/transactions', { items: [{ productId: original.id, qty: 10 }], paymentMethod: 'tunai' });

  // kasir hanya melihat transaksinya hari ini
  const mine = (await call(base, kasir, 'GET', '/transactions?from=2026-01-01&to=2026-12-31')).data;
  assert.equal(mine.length, 1);

  const sum = (await call(base, owner, 'GET', '/reports/summary')).data;
  assert.equal(sum.today.total, 30000);
  assert.equal(sum.lastMonth.total, 13000 + 14000 + 21000);
  assert.equal(sum.year.total, 13000 + 14000 + 21000 + 30000);

  const rangeDay = (await call(base, owner, 'GET', '/reports/range?from=2026-03-01&to=2026-03-31')).data;
  assert.equal(rangeDay.series.length, 31);
  assert.equal(rangeDay.series[9].total, 27000);
  assert.equal(rangeDay.voids.trx_count, 1);
  assert.equal(rangeDay.closing.shortage, -1000);
  assert.equal(rangeDay.products[0].name, 'Es Teh Leci');
  assert.equal(rangeDay.products[0].qty, 6);

  const rangeMonth = (await call(base, owner, 'GET', '/reports/range?from=2026-01-01&to=2026-12-31&group=month')).data;
  assert.equal(rangeMonth.series.length, 12);
  assert.equal(rangeMonth.series[2].total, 48000);
  assert.equal(rangeMonth.series[3].total, 30000);

  const csv = await call(base, owner, 'GET', '/reports/export.csv?from=2026-03-01&to=2026-04-30');
  assert.match(csv.data, /Kode,Tanggal,Jam,Kasir/);
  assert.match(csv.data, /TRX-20260310-001,2026-03-10,09:00:00,Andi,Es Teh Original,3000,2,6000,13000,tunai,Lunas/);

  // nonaktifkan kasir -> sesi dicabut
  await call(base, owner, 'PUT', `/users/${k.data.id}`, { active: false });
  assert.equal((await call(base, kasir, 'GET', '/me')).status, 401);
});

test('PIN dikunci setelah 5 kali salah', async (t) => {
  const { server, base } = await start();
  t.after(() => server.close());
  const s = await call(base, null, 'POST', '/setup', { name: 'Bos', pin: '1234' });
  const id = s.data.user.id;
  for (let i = 0; i < 5; i++) assert.equal((await call(base, null, 'POST', '/login', { userId: id, pin: '9999' })).status, 401);
  assert.equal((await call(base, null, 'POST', '/login', { userId: id, pin: '1234' })).status, 429);
});
