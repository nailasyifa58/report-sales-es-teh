'use strict';
// Menguji supabase.sql di PostgreSQL lokal yang meniru Supabase.
// Butuh DATABASE_URL ke database kosong (default: postgres://postgres@127.0.0.1:54329/kasir_test).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPool, rpc } = require('./rpc');

const pool = createPool();
const EMULASI = fs.readFileSync(path.join(__dirname, 'emulasi-supabase.sql'), 'utf8');
const SKEMA = fs.readFileSync(path.join(__dirname, '..', 'supabase.sql'), 'utf8');

let now = '2026-03-10T02:00:00Z'; // 09:00 WIB
const call = (fn, args) => rpc(pool, fn, args, { now });
async function fails(promise, pattern) {
  await assert.rejects(promise, (e) => { assert.match(e.message, pattern); return true; });
}

async function setupCode() {
  return (await pool.query("select value from kasir.settings where key = 'setup_code'")).rows[0]?.value;
}

async function reset() {
  await pool.query(`drop schema if exists kasir cascade;
    do $$ declare f record; begin
      for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname like 'kasir\\_%' loop
        execute 'drop function ' || f.sig;
      end loop;
    end $$;`);
  await pool.query(EMULASI);
  await pool.query(SKEMA);
  setupArgs = { p_code: await setupCode() };
}
let setupArgs = {};

test.after(() => pool.end());

test('alur lengkap: setup, kasir jualan, tutup kasir, laporan pemilik', async () => {
  await reset();
  now = '2026-03-10T02:00:00Z';
  assert.equal((await call('kasir_status')).needsSetup, true);

  assert.match(setupArgs.p_code, /^[0-9A-F]{8}$/);
  await fails(call('kasir_setup', { p_code: 'SALAH123', p_shop_name: 'Es Teh Uji', p_name: 'Bos', p_pin: '1234' }), /Kode pemasangan salah/);
  await fails(call('kasir_setup', { p_code: null, p_shop_name: 'Es Teh Uji', p_name: 'Bos', p_pin: '1234' }), /Kode pemasangan salah/);
  const setup = await call('kasir_setup', { p_code: setupArgs.p_code.toLowerCase(), p_shop_name: 'Es Teh Uji', p_name: 'Bos', p_pin: '1234', p_sample_menu: true });
  assert.equal(await setupCode(), undefined); // kode hangus setelah dipakai
  const owner = setup.token;
  assert.equal(setup.user.role, 'owner');
  await fails(call('kasir_setup', { ...setupArgs, p_shop_name: 'X', p_name: 'X', p_pin: '1111' }), /sudah disiapkan/);
  // menjalankan ulang supabase.sql setelah disiapkan: data tetap, tidak ada kode baru
  await pool.query(SKEMA);
  assert.equal(await setupCode(), undefined);
  assert.equal((await call('kasir_login_users')).length, 1);
  assert.equal((await call('kasir_status')).shopName, 'Es Teh Uji');

  const k = await call('kasir_save_user', { p_token: owner, p_id: null, p_name: 'Andi', p_role: 'kasir', p_pin: '5555' });
  assert.equal((await call('kasir_login', { p_user_id: k.id, p_pin: '0000' })).ok, false);
  const login = await call('kasir_login', { p_user_id: k.id, p_pin: '5555' });
  assert.equal(login.ok, true);
  const kasir = login.token;

  await fails(call('kasir_summary', { p_token: kasir }), /Hanya pemilik/);
  await fails(call('kasir_save_product', { p_token: kasir, p_id: null, p_name: 'X', p_category: 'X', p_price: 1 }), /Hanya pemilik/);
  await fails(call('kasir_users', { p_token: kasir }), /Hanya pemilik/);

  const products = await call('kasir_products', { p_token: kasir });
  const original = products.find((p) => p.name === 'Es Teh Original'); // 3000
  const leci = products.find((p) => p.name === 'Es Teh Leci'); // 7000

  // harga dari server, bukan dari HP
  const t1 = await call('kasir_create_transaction', {
    p_token: kasir, p_items: [{ productId: original.id, qty: 2, price: 1 }, { productId: leci.id, qty: 1 }],
    p_payment_method: 'tunai', p_cash_received: 20000,
  });
  assert.equal(t1.total, 13000);
  assert.equal(t1.item_count, 3);
  assert.equal(t1.local_date, '2026-03-10');
  assert.equal(t1.local_time, '09:00:00');
  assert.equal(t1.code, 'TRX-20260310-001');
  assert.equal(t1.kasir, 'Andi');
  assert.deepEqual(t1.items.map((i) => i.name), ['Es Teh Original', 'Es Teh Leci']);

  await fails(call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: leci.id, qty: 1 }], p_payment_method: 'tunai', p_cash_received: 5000 }), /kurang dari total/);
  await fails(call('kasir_create_transaction', { p_token: kasir, p_items: [], p_payment_method: 'tunai' }), /kosong/);
  await fails(call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: leci.id, qty: 'x' }], p_payment_method: 'tunai' }), /tidak valid/);
  await fails(call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: 99999, qty: 1 }], p_payment_method: 'tunai' }), /tidak ditemukan/);
  await fails(call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: leci.id, qty: 1 }], p_payment_method: 'kartu' }), /Metode/);

  const t2 = await call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: leci.id, qty: 2 }], p_payment_method: 'qris' });
  assert.equal(t2.total, 14000);
  assert.equal(t2.cash_received, null);
  const t3 = await call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: original.id, qty: 1 }], p_payment_method: 'tunai' });
  assert.equal(t3.cash_received, 3000);
  assert.equal(t3.code, 'TRX-20260310-003');

  await fails(call('kasir_void_transaction', { p_token: kasir, p_id: t3.id, p_reason: ' ' }), /Alasan/);
  const v = await call('kasir_void_transaction', { p_token: kasir, p_id: t3.id, p_reason: 'salah input' });
  assert.equal(v.status, 'void');
  assert.equal(v.voided_by_name, 'Andi');

  // tutup kasir: tunai seharusnya 13000, disetor 12000 -> kurang 1000
  const shift = await call('kasir_shift', { p_token: kasir });
  assert.equal(shift.open.cash, 13000);
  assert.equal(shift.open.qris, 14000);
  const c = await call('kasir_close_shift', { p_token: kasir, p_actual_cash: 12000 });
  assert.equal(c.difference, -1000);
  assert.equal(c.kasir, 'Andi');
  await fails(call('kasir_close_shift', { p_token: kasir, p_actual_cash: 0 }), /Belum ada transaksi/);
  await fails(call('kasir_void_transaction', { p_token: kasir, p_id: t1.id, p_reason: 'x' }), /sudah masuk tutup kasir/);

  // hari berikutnya & bulan berikutnya
  now = '2026-03-11T10:30:00Z';
  await call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: leci.id, qty: 3 }], p_payment_method: 'transfer' });
  await fails(call('kasir_void_transaction', { p_token: kasir, p_id: t2.id, p_reason: 'x' }), /hari yang sama/);
  now = '2026-04-01T01:00:00Z';
  await call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: original.id, qty: 10 }], p_payment_method: 'tunai' });

  // kasir hanya melihat transaksinya hari ini, walau meminta rentang lain
  const mine = await call('kasir_transactions', { p_token: kasir, p_from: '2026-01-01', p_to: '2026-12-31' });
  assert.equal(mine.length, 1);
  const all = await call('kasir_transactions', { p_token: owner, p_from: '2026-03-01', p_to: '2026-03-31' });
  assert.equal(all.length, 4);
  assert.equal((await call('kasir_transactions', { p_token: owner, p_from: '2026-03-01', p_to: '2026-03-31', p_status: 'void' })).length, 1);

  const sum = await call('kasir_summary', { p_token: owner });
  assert.equal(sum.today.total, 30000);
  assert.equal(sum.lastMonth.total, 13000 + 14000 + 21000);
  assert.equal(sum.year.total, 13000 + 14000 + 21000 + 30000);
  assert.equal(sum.last7.length, 7);
  assert.equal(sum.kasirToday[0].name, 'Andi');

  const rangeDay = await call('kasir_report', { p_token: owner, p_from: '2026-03-01', p_to: '2026-03-31', p_group: 'day' });
  assert.equal(rangeDay.series.length, 31);
  assert.equal(rangeDay.series[9].key, '2026-03-10');
  assert.equal(rangeDay.series[9].total, 27000);
  assert.equal(rangeDay.voids.trx_count, 1);
  assert.equal(rangeDay.closing.shortage, -1000);
  assert.equal(rangeDay.products[0].name, 'Es Teh Leci');
  assert.equal(rangeDay.products[0].qty, 6);
  assert.deepEqual(rangeDay.hours.map((h) => h.hour), [9, 17]);

  const rangeMonth = await call('kasir_report', { p_token: owner, p_from: '2026-01-01', p_to: '2026-12-31', p_group: 'month' });
  assert.equal(rangeMonth.series.length, 12);
  assert.equal(rangeMonth.series[2].key, '2026-03');
  assert.equal(rangeMonth.series[2].total, 48000);
  assert.equal(rangeMonth.series[3].total, 30000);

  // nonaktifkan kasir -> sesinya dicabut
  await call('kasir_save_user', { p_token: owner, p_id: k.id, p_name: '', p_active: false });
  await fails(call('kasir_me', { p_token: kasir }), /masuk/);
  assert.equal((await call('kasir_login_users')).some((u) => u.name === 'Andi'), false);
  await fails(call('kasir_save_user', { p_token: owner, p_id: setup.user.id, p_name: '', p_active: false }), /akun sendiri/);
});

test('PIN dikunci makin lama setelah berkali-kali salah', async () => {
  await reset();
  const s = await call('kasir_setup', { ...setupArgs, p_shop_name: 'X', p_name: 'Bos', p_pin: '1234' });
  const id = s.user.id;
  for (let i = 0; i < 5; i++) assert.equal((await call('kasir_login', { p_user_id: id, p_pin: '9999' })).error, 'PIN salah');
  const locked = await call('kasir_login', { p_user_id: id, p_pin: '1234' });
  assert.equal(locked.ok, false);
  assert.match(locked.error, /Terlalu banyak PIN salah/);
  // kunci berikutnya lebih lama (2 menit setelah 10 kali salah)
  await pool.query("update kasir.login_fail set locked_until = now() - interval '1 second'");
  for (let i = 0; i < 5; i++) await call('kasir_login', { p_user_id: id, p_pin: '9999' });
  const { rows } = await pool.query('select fails, extract(epoch from locked_until - now()) as wait from kasir.login_fail');
  assert.equal(rows[0].fails, 10);
  assert.ok(rows[0].wait > 100 && rows[0].wait <= 120, `kunci ${rows[0].wait} detik`);
  // setelah kunci habis, PIN benar bisa masuk dan hitungan direset
  await pool.query("update kasir.login_fail set locked_until = now() - interval '1 second'");
  assert.equal((await call('kasir_login', { p_user_id: id, p_pin: '1234' })).ok, true);
  assert.equal((await pool.query('select count(*)::int as n from kasir.login_fail')).rows[0].n, 0);
});

test('pengeluaran: mengurangi setoran laci dan masuk ke laba', async () => {
  await reset();
  now = '2026-05-05T03:00:00Z'; // 10:00 WIB
  const owner = (await call('kasir_setup', { ...setupArgs, p_shop_name: 'X', p_name: 'Bos', p_pin: '1234', p_sample_menu: true })).token;
  const k = await call('kasir_save_user', { p_token: owner, p_id: null, p_name: 'Sari', p_pin: '2222' });
  const kasir = (await call('kasir_login', { p_user_id: k.id, p_pin: '2222' })).token;
  const thai = (await call('kasir_products', { p_token: kasir })).find((p) => p.name === 'Thai Tea'); // 8000
  await call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: thai.id, qty: 5 }], p_payment_method: 'tunai' });

  await fails(call('kasir_add_expense', { p_token: kasir, p_category: '', p_description: null, p_amount: 1000 }), /wajib/);
  await fails(call('kasir_add_expense', { p_token: kasir, p_category: 'Es batu', p_description: null, p_amount: 0 }), /tidak valid/);
  const es = await call('kasir_add_expense', { p_token: kasir, p_category: 'Es batu', p_description: '2 balok', p_amount: 10000, p_source: 'pemilik' });
  assert.equal(es.source, 'laci'); // kasir selalu dari laci
  assert.equal(es.local_time, '10:00:00');
  const salah = await call('kasir_add_expense', { p_token: kasir, p_category: 'Gas', p_description: null, p_amount: 5000 });
  assert.equal((await call('kasir_delete_expense', { p_token: kasir, p_id: salah.id })).status, 'deleted');

  const sewa = await call('kasir_add_expense', { p_token: owner, p_category: 'Sewa tempat', p_description: null, p_amount: 500000, p_source: 'pemilik', p_date: '2026-05-01' });
  assert.equal(sewa.local_date, '2026-05-01');
  await fails(call('kasir_add_expense', { p_token: owner, p_category: 'X', p_description: null, p_amount: 1, p_source: 'laci', p_date: '2026-05-01' }), /hanya bisa dicatat untuk hari ini/);
  await fails(call('kasir_add_expense', { p_token: owner, p_category: 'X', p_description: null, p_amount: 1, p_source: 'pemilik', p_date: '2026-06-01' }), /Tanggal/);

  assert.equal((await call('kasir_expenses', { p_token: kasir })).length, 2);
  const cats = await call('kasir_expense_categories', { p_token: kasir });
  assert.deepEqual(cats[0], { name: 'Es batu', kind: 'bahan' });
  assert.ok(cats.some((c) => c.name === 'Gaji karyawan' && c.kind === 'operasional'));
  assert.equal(es.kind, 'bahan'); // ditebak dari nama
  assert.equal(sewa.kind, 'operasional');

  const shift = (await call('kasir_shift', { p_token: kasir })).open;
  assert.equal(shift.cash_sales, 40000);
  assert.equal(shift.expense_cash, 10000);
  assert.equal(shift.cash, 30000);
  const c = await call('kasir_close_shift', { p_token: kasir, p_actual_cash: 30000 });
  assert.equal(c.expected_cash, 30000);
  assert.equal(c.expense_cash, 10000);
  assert.equal(c.difference, 0);
  await fails(call('kasir_delete_expense', { p_token: kasir, p_id: es.id }), /tutup kasir/);

  const sum = await call('kasir_summary', { p_token: owner });
  assert.equal(sum.today.total, 40000);
  assert.equal(sum.today.expense, 10000);
  // es batu = belanja bahan: tidak dikurangkan dari laba (masuk lewat HPP), tapi tetap mengurangi uang laci
  assert.equal(sum.today.opex, 0);
  assert.equal(sum.today.profit, 40000);
  assert.equal(sum.today.hpp_missing, 5);
  assert.equal(sum.month.expense, 510000);
  assert.equal(sum.month.opex, 500000);
  assert.equal(sum.month.profit, 40000 - 500000);

  const r = await call('kasir_report', { p_token: owner, p_from: '2026-05-01', p_to: '2026-05-31', p_group: 'day' });
  assert.equal(r.series[0].expense, 500000);
  assert.equal(r.series[4].profit, 40000);
  assert.equal(r.series[0].profit, -500000);
  assert.deepEqual(r.ledger.map((l) => [l.kind, l.source, l.name, l.total]), [['bahan', 'laci', 'Es batu', 10000], ['operasional', 'pemilik', 'Sewa tempat', 500000]]);
  assert.equal(r.expenseCategories[0].name, 'Sewa tempat');
  assert.equal(r.expenseCategories.length, 2); // yang dihapus tidak dihitung
});

test('transaksi offline: dikirim ulang tidak ganda, waktu dari HP dipakai bila masuk akal', async () => {
  await reset();
  now = '2026-07-20T05:00:00Z'; // 12:00 WIB
  const owner = (await call('kasir_setup', { ...setupArgs, p_shop_name: 'X', p_name: 'Bos', p_pin: '1234', p_sample_menu: true })).token;
  const p = (await call('kasir_products', { p_token: owner }))[0];
  const id = '0b9f3c1e-6a43-4d2b-9d0a-6f1f0e7a1b11';
  const args = { p_token: owner, p_items: [{ productId: p.id, qty: 1 }], p_payment_method: 'tunai', p_client_id: id, p_client_time: '2026-07-19T13:15:00Z' };
  const a = await call('kasir_create_transaction', args);
  const b = await call('kasir_create_transaction', args);
  assert.equal(a.id, b.id);
  assert.equal(a.local_date, '2026-07-19');
  assert.equal(a.local_time, '20:15:00');
  assert.equal((await pool.query('select count(*)::int as n from kasir.transactions')).rows[0].n, 1);
  // waktu HP yang tidak masuk akal (lebih dari 3 hari lalu / masa depan) diganti waktu server
  const old = await call('kasir_create_transaction', { ...args, p_client_id: '0b9f3c1e-6a43-4d2b-9d0a-6f1f0e7a1b12', p_client_time: '2026-07-01T00:00:00Z' });
  assert.equal(old.local_date, '2026-07-20');
  const future = await call('kasir_create_transaction', { ...args, p_client_id: '0b9f3c1e-6a43-4d2b-9d0a-6f1f0e7a1b13', p_client_time: '2026-07-25T00:00:00Z' });
  assert.equal(future.local_time, '12:00:00');
  // menu yang sudah disembunyikan tetap bisa masuk (transaksi offline dibuat sebelum menu disembunyikan)
  await call('kasir_save_product', { p_token: owner, p_id: p.id, p_name: p.name, p_category: p.category, p_price: p.price, p_active: false });
  const late = await call('kasir_create_transaction', { ...args, p_client_id: '0b9f3c1e-6a43-4d2b-9d0a-6f1f0e7a1b14', p_client_time: null });
  assert.equal(late.status, 'paid');
});

test('zona waktu toko bisa diganti (WITA)', async () => {
  await reset();
  now = '2026-08-01T16:30:00Z'; // 23:30 WIB = 00:30 WITA tanggal 2
  const owner = (await call('kasir_setup', { ...setupArgs, p_shop_name: 'X', p_name: 'Bos', p_pin: '1234' })).token;
  assert.equal((await call('kasir_me', { p_token: owner })).today, '2026-08-01');
  await fails(call('kasir_save_settings', { p_token: owner, p_shop_name: 'X', p_timezone: 'Mars/Olympus' }), /Zona waktu/);
  const s = await call('kasir_save_settings', { p_token: owner, p_shop_name: 'Es Teh Bali', p_timezone: 'Asia/Makassar' });
  assert.equal(s.timezone, 'Asia/Makassar');
  assert.equal((await call('kasir_me', { p_token: owner })).today, '2026-08-02');
});

test('keamanan: data hanya bisa diakses lewat fungsi kasir_* dengan sesi yang sah', async () => {
  await reset();
  const s = await call('kasir_setup', { ...setupArgs, p_shop_name: 'X', p_name: 'Bos', p_pin: '1234' });
  const asAnon = async (sql) => {
    const c = await pool.connect();
    try {
      await c.query('begin'); await c.query('set local role anon');
      return await c.query(sql);
    } finally { await c.query('rollback'); c.release(); }
  };
  await assert.rejects(asAnon('select * from kasir.users'), /permission denied/);
  await assert.rejects(asAnon('select * from kasir.sessions'), /permission denied/);
  await assert.rejects(asAnon("select kasir.new_session(1)"), /permission denied/);
  await assert.rejects(asAnon("insert into kasir.users(name, role, pin_hash) values ('x', 'owner', 'x')"), /permission denied/);
  // tidak ada tabel kasir yang terbuka di skema public
  const { rows } = await pool.query("select count(*)::int as n from pg_tables where schemaname = 'public' and tablename like 'kasir%'");
  assert.equal(rows[0].n, 0);
  // fungsi tanpa token / token palsu ditolak
  await fails(call('kasir_summary', { p_token: null }), /masuk/);
  await fails(call('kasir_transactions', { p_token: 'palsu' }), /masuk/);
  await fails(call('kasir_products', { p_token: '' }), /masuk/);
  // PIN dan token tidak disimpan apa adanya
  const u = (await pool.query('select pin_hash from kasir.users')).rows[0];
  assert.notEqual(u.pin_hash, '1234');
  assert.match(u.pin_hash, /^\$2a\$/);
  const sess = (await pool.query('select token_hash from kasir.sessions')).rows[0];
  assert.notEqual(sess.token_hash, s.token);
  // ganti PIN mengeluarkan perangkat lain
  const other = (await call('kasir_login', { p_user_id: s.user.id, p_pin: '1234' })).token;
  await fails(call('kasir_change_pin', { p_token: s.token, p_old_pin: '0000', p_new_pin: '4321' }), /PIN lama salah/);
  await call('kasir_change_pin', { p_token: s.token, p_old_pin: '1234', p_new_pin: '4321' });
  await fails(call('kasir_me', { p_token: other }), /masuk/);
  assert.equal((await call('kasir_me', { p_token: s.token })).user.name, 'Bos');
});

test('HPP per menu, laba rugi & uang masuk', async () => {
  await reset();
  now = '2026-09-10T03:00:00Z';
  const owner = (await call('kasir_setup', { ...setupArgs, p_shop_name: 'X', p_name: 'Bos', p_pin: '1234', p_sample_menu: true })).token;
  const k = await call('kasir_save_user', { p_token: owner, p_id: null, p_name: 'Sari', p_pin: '2222' });
  const kasir = (await call('kasir_login', { p_user_id: k.id, p_pin: '2222' })).token;
  const prods = await call('kasir_products', { p_token: owner, p_all: true });
  const leci = prods.find((p) => p.name === 'Es Teh Leci'); // 7000
  const thai = prods.find((p) => p.name === 'Thai Tea'); // 8000
  assert.equal(leci.hpp, null);
  assert.equal('hpp' in (await call('kasir_products', { p_token: kasir }))[0], false); // kasir tidak melihat HPP

  // jual sebelum HPP diisi
  await call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: leci.id, qty: 2 }], p_payment_method: 'tunai' });

  // bahan: teh 20.000/1000 g, gula 18.000/1000 g, sirup 60.000/600 ml, cup 45.000/100 pcs
  const bahan = {};
  for (const [name, unit, price, qty] of [['Teh', 'gram', 20000, 1000], ['Gula', 'gram', 18000, 1000], ['Sirup leci', 'ml', 60000, 600], ['Cup', 'pcs', 45000, 100]]) {
    bahan[name] = (await call('kasir_save_ingredient', { p_token: owner, p_id: null, p_name: name, p_unit: unit, p_pack_price: price, p_pack_qty: qty })).id;
  }
  await fails(call('kasir_save_ingredient', { p_token: owner, p_id: null, p_name: 'X', p_unit: 'kg', p_pack_price: 1, p_pack_qty: 1 }), /Satuan/);
  await fails(call('kasir_save_ingredient', { p_token: owner, p_id: null, p_name: 'X', p_unit: 'gram', p_pack_price: 1, p_pack_qty: 0 }), /Isi kemasan/);
  await fails(call('kasir_save_ingredient', { p_token: kasir, p_id: null, p_name: 'X', p_unit: 'gram', p_pack_price: 1, p_pack_qty: 1 }), /Hanya pemilik/);

  // Es Teh Leci: 5 g teh (100) + 20 g gula (360) + 30 ml sirup (3000) + 1 cup (450) = 3910
  const r1 = await call('kasir_save_recipe', { p_token: owner, p_product_id: leci.id, p_items: [
    { ingredientId: bahan.Teh, qty: 5 }, { ingredientId: bahan.Gula, qty: 12.5 }, { ingredientId: bahan.Gula, qty: 7.5 },
    { ingredientId: bahan['Sirup leci'], qty: 30 }, { ingredientId: bahan.Cup, qty: 1 }] });
  assert.equal(r1.hpp, 3910);
  await fails(call('kasir_save_recipe', { p_token: owner, p_product_id: leci.id, p_items: [{ ingredientId: bahan.Teh, qty: -1 }] }), /Takaran/);
  await fails(call('kasir_save_recipe', { p_token: owner, p_product_id: leci.id, p_items: [{ ingredientId: 99999, qty: 1 }] }), /tidak ditemukan/);
  // Thai Tea: HPP diketik langsung
  const t = await call('kasir_save_product', { p_token: owner, p_id: thai.id, p_name: thai.name, p_category: thai.category, p_price: 8000, p_active: true, p_hpp_manual: 3500 });
  assert.equal(t.hpp, 3500);

  const data = await call('kasir_hpp_data', { p_token: owner });
  assert.equal(data.ingredients.length, 4);
  assert.equal(Number(data.ingredients.find((g) => g.name === 'Gula').unit_cost), 18);
  assert.equal(data.products.find((p) => p.id === leci.id).recipe.length, 4);
  assert.equal(data.missing, 2);
  assert.equal(data.fillable, 2);

  const trx = await call('kasir_create_transaction', { p_token: kasir, p_items: [{ productId: leci.id, qty: 1 }, { productId: thai.id, qty: 2 }], p_payment_method: 'qris' });
  assert.equal(trx.total, 23000);
  let sum = (await call('kasir_summary', { p_token: owner })).today;
  assert.equal(sum.total, 14000 + 23000);
  assert.equal(sum.hpp, 3910 + 7000);
  assert.equal(sum.hpp_missing, 2);

  // isi HPP penjualan lama
  assert.equal((await call('kasir_apply_cost', { p_token: owner })).updated, 2);
  // harga gula naik: HPP menu berubah, penjualan yang sudah tercatat tidak
  await call('kasir_save_ingredient', { p_token: owner, p_id: bahan.Gula, p_name: 'Gula', p_unit: 'gram', p_pack_price: 20000, p_pack_qty: 1000 });
  assert.equal((await call('kasir_products', { p_token: owner, p_all: true })).find((p) => p.id === leci.id).hpp, 3950);

  // kas: biaya operasional, beli alat, ambil uang pribadi, modal, pendapatan lain
  await call('kasir_add_expense', { p_token: owner, p_category: 'Gaji karyawan', p_description: null, p_amount: 5000, p_source: 'pemilik' });
  await call('kasir_add_expense', { p_token: owner, p_category: 'Blender', p_description: null, p_amount: 300000, p_source: 'pemilik', p_kind: 'aset' });
  await call('kasir_add_expense', { p_token: owner, p_category: 'Ambil uang pribadi', p_description: null, p_amount: 20000, p_source: 'pemilik', p_kind: 'prive' });
  const modal = await call('kasir_add_expense', { p_token: owner, p_category: 'Tambahan modal', p_description: null, p_amount: 1000000, p_source: 'laci', p_kind: 'modal' });
  assert.equal(modal.source, 'pemilik'); // uang masuk tidak masuk laci
  await call('kasir_add_expense', { p_token: owner, p_category: 'Jual kardus bekas', p_description: null, p_amount: 2000, p_kind: 'pendapatan_lain' });
  await fails(call('kasir_add_expense', { p_token: kasir, p_category: 'Ambil', p_description: null, p_amount: 1, p_kind: 'prive' }), /Hanya pemilik/);
  await fails(call('kasir_add_expense', { p_token: owner, p_category: 'X', p_description: null, p_amount: 1, p_kind: 'hutang' }), /Jenis/);

  sum = (await call('kasir_summary', { p_token: owner })).today;
  assert.equal(sum.hpp, 3910 * 3 + 7000);
  assert.equal(sum.gross, 37000 - 18730);
  assert.equal(sum.opex, 5000);
  assert.equal(sum.other_income, 2000);
  assert.equal(sum.profit, 37000 - 18730 - 5000 + 2000);
  assert.equal(sum.expense, 5000 + 300000 + 20000); // semua uang keluar
  assert.equal(sum.hpp_missing, 0);

  const r = await call('kasir_report', { p_token: owner, p_from: '2026-09-10', p_to: '2026-09-10' });
  const p = r.products.find((x) => x.name === 'Es Teh Leci');
  assert.deepEqual([p.qty, p.total, p.hpp, p.gross], [3, 21000, 11730, 9270]);
  assert.equal(r.series[0].profit, sum.profit);
  assert.equal(r.expenseCategories.some((c) => c.name === 'Tambahan modal'), false);
  assert.equal(r.ledger.find((l) => l.kind === 'modal').total, 1000000);

  // HPP per item hanya terlihat oleh pemilik
  assert.equal((await call('kasir_transactions', { p_token: owner }))[0].items[0].cost, 3910);
  assert.equal('cost' in (await call('kasir_transactions', { p_token: kasir }))[0].items[0], false);

  // shift kasir: modal/pendapatan lain tidak memengaruhi laci
  assert.equal((await call('kasir_shift', { p_token: kasir })).open.cash, 14000);
});
