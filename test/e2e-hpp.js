// Uji browser fitur HPP, kas & laba rugi (butuh data dari test/e2e-browser.js; PIN pemilik 654321).
const { chromium, devices } = require('playwright');
const BASE = 'http://localhost:54321/';
const OUT = process.env.OUT || require('node:os').tmpdir();
(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  const toast = async () => (await page.locator('.toast').last().textContent({ timeout: 3000 }).catch(() => '')).trim();
  await page.goto(BASE);
  await page.click('.user-btn:has-text("Naila")');
  for (const k of '654321') await page.click(`.pinpad [data-k="${k}"]`);
  await page.click('.pinpad [data-k="ok"]');
  await page.waitForSelector('h1:has-text("Dashboard")');
  console.log('dashboard split:', (await page.locator('.stat-split').first().textContent()).replace(/\s+/g, ' '));

  await page.goto(BASE + '#/bahan');
  await page.waitForSelector('#addIng');
  for (const [n, u, pr, q] of [['Teh', 'gram', '20000', '1.000'], ['Gula', 'gram', '18000', '1.000'], ['Sirup leci', 'ml', '60000', '600'], ['Cup', 'pcs', '45000', '100']]) {
    await page.click('#addIng');
    await page.fill('.modal [name=name]', n);
    await page.selectOption('.modal [name=unit]', u);
    await page.fill('.modal [name=price]', pr);
    await page.fill('.modal [name=qty]', q);
    if (n === 'Sirup leci') console.log('per unit preview:', await page.locator('#per .num').textContent());
    await page.click('.modal button.primary');
    await page.waitForSelector(`td:has-text("${n}")`);
  }
  // resep Es Teh Leci
  const row = page.locator('tr', { has: page.locator('strong', { hasText: /^Es Teh Leci$/ }) });
  await row.locator('[data-recipe]').click();
  await page.waitForSelector('#rows select');
  const setRow = async (i, name, qty) => {
    await page.locator('#rows [data-i]').nth(i).locator('select').selectOption({ label: name });
    await page.locator('#rows [data-i]').nth(i).locator('input').fill(qty);
    await page.locator('#rows [data-i]').nth(i).locator('input').dispatchEvent('input');
  };
  await setRow(0, 'Teh', '5');
  for (const [i, n, q] of [[1, 'Gula', '20'], [2, 'Sirup leci', '30'], [3, 'Cup', '1']]) { await page.click('#addRow'); await setRow(i, n, q); }
  console.log('recipe hpp:', await page.locator('#tHpp').textContent(), '| untung:', await page.locator('#tUntung').textContent());
  await page.screenshot({ path: OUT + '/hpp-recipe.png' });
  await page.click('#save');
  await page.waitForTimeout(600);
  console.log('toast:', await toast());
  const apply = await page.locator('#apply').count();
  console.log('apply button:', apply, apply ? await page.locator('.alert').nth(1).textContent().then((t) => t.replace(/\s+/g, ' ').slice(0, 90)) : '');
  if (apply) { await page.click('#apply'); await page.waitForTimeout(600); console.log('apply toast:', await toast()); }
  await page.screenshot({ path: OUT + '/hpp-bahan.png', fullPage: true });

  // menu: HPP manual Thai Tea
  await page.goto(BASE + '#/menu');
  await page.waitForSelector('[data-edit]');
  const trow = page.locator('tr', { has: page.locator('strong', { hasText: /^Thai Tea$/ }) });
  await trow.locator('[data-edit]').click();
  await page.fill('.modal [name=hpp]', '3500');
  await page.click('.modal button.primary');
  await page.waitForTimeout(600);
  console.log('thai row:', (await trow.textContent()).replace(/\s+/g, ' '));

  // jual 1 leci + 1 thai
  await page.goto(BASE + '#/kasir');
  await page.waitForSelector('.product');
  await page.click('.product:has-text("Es Teh Leci")');
  await page.click('.product:has-text("Thai Tea")');
  await page.click('#pay');
  await page.waitForSelector('.modal .receipt');
  await page.click('.modal [data-close]');

  // kas: biaya operasional, beli alat, modal masuk
  await page.goto(BASE + '#/pengeluaran');
  await page.waitForSelector('#f');
  await page.click('[data-cat="Gaji karyawan"]');
  console.log('kind after chip:', await page.inputValue('[name=kind]'), '|', await page.locator('#kindHelp').textContent());
  await page.fill('[name=amount]', '50000');
  await page.click('#f button.primary'); await page.waitForTimeout(600); console.log(await toast());
  await page.fill('[name=category]', 'Blender');
  await page.selectOption('[name=kind]', 'aset');
  await page.fill('[name=amount]', '300000');
  await page.click('#f button.primary'); await page.waitForTimeout(600); console.log(await toast());
  await page.click('[data-mode="masuk"]');
  await page.waitForSelector('h2:has-text("uang masuk")');
  await page.click('[data-cat="Tambahan modal"]');
  await page.fill('[name=amount]', '1000000');
  await page.click('#f button.primary'); await page.waitForTimeout(600); console.log(await toast());
  await page.screenshot({ path: OUT + '/hpp-kas.png', fullPage: true });

  await page.goto(BASE + '#/laporan');
  await page.waitForSelector('.statement');
  const tables = await page.locator('.statement').allTextContents();
  console.log('LABA RUGI:', tables[0].replace(/\s+/g, ' '));
  console.log('ARUS KAS:', tables[1].replace(/\s+/g, ' '));
  console.log('stats:', await page.locator('.stat .value').allTextContents());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#csvPl')]);
  await dl.saveAs(OUT + '/lr.csv');
  console.log(require('fs').readFileSync(OUT + '/lr.csv', 'utf8'));
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('[data-csv-sales]')]);
  await dl2.saveAs(OUT + '/pj.csv');
  console.log(require('fs').readFileSync(OUT + '/pj.csv', 'utf8').split('\n').slice(0, 3).join('\n'));
  await page.screenshot({ path: OUT + '/hpp-laporan.png', fullPage: true });

  await page.goto(BASE + '#/dashboard');
  await page.waitForSelector('#c7 svg');
  console.log('dashboard split:', (await page.locator('.stat-split').first().textContent()).replace(/\s+/g, ' '));

  // HP
  const m = await browser.newContext({ ...devices['iPhone SE'] });
  const mp = await m.newPage();
  mp.on('pageerror', (e) => errors.push('m: ' + e.message));
  await mp.goto(BASE);
  await mp.evaluate((t) => { for (const [k, v] of Object.entries(t)) localStorage.setItem(k, v); }, await page.evaluate(() => ({ ...localStorage })));
  for (const r of ['bahan', 'laporan', 'pengeluaran', 'menu', 'akun']) {
    await mp.goto(BASE + '#/' + r); await mp.reload(); await mp.waitForTimeout(900);
    console.log('mobile', r, 'overflow:', await mp.evaluate(() => document.documentElement.scrollWidth - innerWidth));
    if (r === 'bahan' || r === 'laporan') await mp.screenshot({ path: OUT + `/m-${r}.png`, fullPage: true });
  }
  await mp.goto(BASE + '#/bahan'); await mp.waitForTimeout(700);
  await mp.locator('[data-recipe]').first().click();
  await mp.waitForTimeout(400);
  await mp.screenshot({ path: OUT + '/m-recipe.png' });
  console.log('ERRORS:', errors.length ? errors : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
