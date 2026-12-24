// Uji ujung-ke-ujung di browser (Playwright) terhadap test/postgrest-tiruan.js.
// Pakai: database baru -> emulasi-supabase.sql + supabase.sql -> npm run tiruan -> node test/e2e-browser.js <KODE_PEMASANGAN>
const { chromium, devices } = require('playwright');
const BASE = 'http://localhost:54321/';
const OUT = process.env.OUT || require('node:os').tmpdir();
const CODE = process.argv[2];
const setOffline = (on) => fetch(BASE + '__offline', { method: 'POST', body: JSON.stringify({ on }) });

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const toastText = async () => (await page.locator('.toast').last().textContent({ timeout: 3000 }).catch(() => ''));

  await page.goto(BASE);
  await page.waitForSelector('input[name=code]');
  // kode salah
  await page.fill('[name=code]', 'SALAH000');
  await page.fill('[name=shopName]', 'Es Teh Segar');
  await page.fill('[name=name]', 'Naila');
  await page.fill('[name=pin]', '123456');
  await page.fill('[name=pin2]', '123456');
  await page.click('button:has-text("Mulai")');
  console.log('wrong code toast:', await toastText());
  await page.fill('[name=code]', CODE.toLowerCase());
  await page.click('button:has-text("Mulai")');
  await page.waitForSelector('h1:has-text("Dashboard")');
  console.log('setup ok, dashboard shown');

  // tambah kasir
  await page.goto(BASE + '#/karyawan');
  await page.click('#add');
  await page.fill('.modal [name=name]', 'Andi');
  await page.fill('.modal [name=pin]', '1111');
  await page.click('.modal button.primary');
  await page.waitForSelector('td:has-text("Andi")');
  // ganti zona waktu & nama usaha
  await page.goto(BASE + '#/akun');
  await page.selectOption('[name=timezone]', 'Asia/Makassar');
  await page.click('#shop button.primary');
  await page.waitForTimeout(500);
  console.log('settings toast:', await toastText());

  // kasir pertama: jual online
  await page.goto(BASE + '#/kasir');
  await page.waitForSelector('.product');
  await page.click('.product:has-text("Es Teh Leci")');
  await page.click('.product:has-text("Es Teh Leci")');
  await page.click('.product:has-text("Thai Tea")');
  await page.click('[data-cash="50000"]');
  await page.click('#pay');
  await page.waitForSelector('.modal .receipt');
  console.log('receipt:', (await page.locator('.modal .alert').textContent()).trim().replace(/\s+/g, ' '));
  await page.screenshot({ path: OUT + '/e2e-receipt.png' });
  await page.click('.modal [data-close]');

  // offline
  await setOffline(true);
  await ctx.setOffline(true);
  await page.click('.product:has-text("Thai Tea")');
  await page.click('#pay');
  await page.waitForSelector('.modal .receipt');
  console.log('offline receipt:', (await page.locator('.modal .alert').textContent()).trim().replace(/\s+/g, ' '));
  console.log('offlinebar:', await page.locator('#offlinebar').textContent());
  await page.click('.modal [data-close]');
  await page.goto(BASE + '#/riwayat').catch(() => {});
  await page.waitForTimeout(800);
  console.log('riwayat pending card:', await page.locator('h2:has-text("Belum terkirim")').count());
  await page.screenshot({ path: OUT + '/e2e-riwayat-offline.png' });
  // reload while offline -> service worker not active over http, so skip reload test here
  await setOffline(false);
  await ctx.setOffline(false);
  await page.waitForTimeout(1500);
  console.log('after online toast:', await toastText());
  console.log('queue length:', await page.evaluate(() => JSON.parse(localStorage.getItem('esteh.antrean') || '[]').length));

  await page.goto(BASE + '#/riwayat');
  await page.waitForSelector('.trx');
  console.log('riwayat trx count (owner today, after sync):', await page.locator('.trx').count());

  // pengeluaran laci
  await page.goto(BASE + '#/pengeluaran');
  await page.waitForSelector('#f');
  await page.click('[data-cat="Es batu"]');
  await page.fill('[name=amount]', '10000');
  await page.selectOption('[name=source]', 'laci');
  await page.click('#f button.primary');
  await page.waitForTimeout(600);
  console.log('expense toast:', await toastText());

  // laporan + CSV
  await page.goto(BASE + '#/laporan');
  await page.waitForSelector('#chart svg');
  const stats = await page.locator('.stat .value').allTextContents();
  console.log('laporan stats:', stats.slice(0, 3));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-csv-sales]')]);
  const fs = require('fs');
  const p = OUT + '/penjualan.csv';
  await dl.saveAs(p);
  console.log('csv name:', dl.suggestedFilename());
  console.log(fs.readFileSync(p, 'utf8').trim());
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('[data-csv-exp]')]);
  await dl2.saveAs(OUT + '/pengeluaran.csv');
  console.log(fs.readFileSync(OUT + '/pengeluaran.csv', 'utf8').trim());
  await page.screenshot({ path: OUT + '/e2e-laporan.png', fullPage: true });

  await page.goto(BASE + '#/dashboard');
  await page.waitForSelector('#c7 svg');
  await page.goto(BASE + '#/transaksi');
  await page.waitForSelector('table');
  await page.goto(BASE + '#/menu');
  await page.waitForSelector('[data-edit]');

  // logout, login sebagai kasir Andi di HP
  await page.goto(BASE + '#/akun');
  await page.click('#logout');
  await page.waitForSelector('.user-btn');
  const m = await browser.newContext({ ...devices['iPhone 13'] });
  const mp = await m.newPage();
  mp.on('pageerror', (e) => errors.push('mobile pageerror: ' + e.message));
  await mp.goto(BASE);
  await mp.click('.user-btn:has-text("Andi")');
  for (const k of '1112') await mp.click(`.pinpad [data-k="${k}"]`);
  await mp.click('.pinpad [data-k="ok"]');
  console.log('wrong pin toast:', await mp.locator('.toast').last().textContent());
  for (const k of '1111') await mp.click(`.pinpad [data-k="${k}"]`);
  await mp.click('.pinpad [data-k="ok"]');
  await mp.waitForSelector('.product');
  console.log('mobile kasir ok; overflow:', await mp.evaluate(() => document.documentElement.scrollWidth - innerWidth));
  // kasir tidak bisa buka laporan
  await mp.goto(BASE + '#/laporan');
  await mp.waitForTimeout(500);
  console.log('kasir route ->', await mp.evaluate(() => location.hash));
  await mp.screenshot({ path: OUT + '/e2e-mobile.png' });

  // kasir offline di HP: muat ulang halaman tanpa internet (service worker)
  await mp.waitForTimeout(1500);
  console.log('sw controlling:', await mp.evaluate(() => !!navigator.serviceWorker.controller));
  await mp.goto(BASE + '#/kasir');
  await mp.waitForSelector('.product');
  await setOffline(true); await m.setOffline(true);
  await mp.reload();
  await mp.waitForSelector('.product', { timeout: 10000 });
  console.log('offline reload ok, products:', await mp.locator('.product').count());
  await mp.click('.product:has-text("Es Teh Original")');
  await mp.click('#cartbar');
  await mp.click('#pay');
  await mp.waitForSelector('.modal .receipt');
  await mp.click('.modal [data-close]');
  await mp.goto(BASE + '#/riwayat');
  await mp.waitForSelector('h2:has-text("Belum terkirim")');
  await mp.screenshot({ path: OUT + '/e2e-mobile-offline.png' });
  await mp.goto(BASE + '#/tutup');
  await mp.waitForTimeout(500);
  console.log('tutup offline:', (await mp.locator('.alert').first().textContent()).trim());
  await setOffline(false); await m.setOffline(false);
  await mp.waitForTimeout(2000);
  console.log('mobile queue after online:', await mp.evaluate(() => JSON.parse(localStorage.getItem('esteh.antrean') || '[]').length));
  await mp.goto(BASE + '#/riwayat');
  await mp.waitForTimeout(800);
  console.log('mobile riwayat trx:', await mp.locator('.trx').count(), 'pending card:', await mp.locator('h2:has-text("Belum terkirim")').count());

  // kasir: pengeluaran laci + tutup kasir. Tunai: 3000 (offline) ; laci -2000 -> 1000
  await mp.goto(BASE + '#/pengeluaran');
  await mp.waitForSelector('#f');
  await mp.fill('[name=category]', 'Es batu');
  await mp.fill('[name=amount]', '2000');
  await mp.click('#f button.primary');
  await mp.waitForTimeout(600);
  await mp.goto(BASE + '#/tutup');
  await mp.waitForSelector('[name=actual]');
  console.log('expected placeholder:', await mp.getAttribute('[name=actual]', 'placeholder'));
  await mp.fill('[name=actual]', '500');
  console.log('diff:', await mp.locator('#diff').textContent());
  await mp.click('#f button.primary');
  await mp.waitForTimeout(800);
  console.log('closing:', (await mp.locator('.trx').first().textContent()).replace(/\s+/g, ' '));
  await mp.screenshot({ path: OUT + '/e2e-mobile-tutup.png' });

  // pemilik melihat laporan tutup kasir
  await page.click('.user-btn:has-text("Naila")');
  for (const k of '123456') await page.click(`.pinpad [data-k="${k}"]`);
  await page.click('.pinpad [data-k="ok"]');
  await page.waitForSelector('h1:has-text("Dashboard")');
  await page.goto(BASE + '#/transaksi');
  await page.waitForSelector('h2:has-text("Laporan tutup kasir")');
  await page.waitForTimeout(500);
  console.log('owner sees closing:', (await page.locator('.trx').first().textContent()).replace(/\s+/g, ' '));
  await page.screenshot({ path: OUT + '/e2e-transaksi.png', fullPage: true });

  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
