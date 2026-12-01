'use strict';
const express = require('express');
const path = require('node:path');
const crypto = require('node:crypto');

const PAYMENT_METHODS = ['tunai', 'qris', 'transfer'];
const SESSION_DAYS = 30;

// ---------- helpers ----------
function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPin(pin, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(pin), salt, 32);
  const target = Buffer.from(hash, 'hex');
  return target.length === test.length && crypto.timingSafeEqual(test, target);
}
function validPin(pin) {
  return typeof pin === 'string' && /^\d{4,6}$/.test(pin);
}
function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}
function cleanText(s, max = 100) {
  return typeof s === 'string' ? s.trim().slice(0, max) : '';
}
function toInt(v) {
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}

function csvEsc(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@]/.test(s) && !/^-?\d+$/.test(s)) s = `'${s}`; // cegah formula injection saat dibuka di Excel
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function sendCsv(res, filename, lines) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send('﻿' + lines.join('\r\n'));
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function createApp({ db, timeZone = 'Asia/Jakarta', now = () => new Date() }) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  function localParts(d = now()) {
    const p = Object.fromEntries(fmt.formatToParts(d).map((x) => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}` };
  }

  const getSetting = (key, def = null) => {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
    return row ? row.value : def;
  };
  const setSetting = (key, value) =>
    db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
  const userCount = () => db.prepare('SELECT COUNT(*) AS c FROM users').get().c;

  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '200kb' }));

  // ---------- auth ----------
  function readToken(req) {
    const h = req.headers.authorization || '';
    if (h.startsWith('Bearer ')) return h.slice(7);
    const m = /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '');
    return m ? m[1] : null;
  }
  function auth(req, res, next) {
    const token = readToken(req);
    if (token) {
      const row = db.prepare(`
        SELECT u.id, u.name, u.role, u.active, s.created_at AS session_at
        FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`).get(token);
      const fresh = row && Date.now() - Date.parse(row.session_at) < SESSION_DAYS * 864e5;
      if (row && row.active && fresh) {
        req.user = { id: row.id, name: row.name, role: row.role };
        req.token = token;
        return next();
      }
    }
    next(new HttpError(401, 'Silakan masuk terlebih dahulu'));
  }
  function ownerOnly(req, _res, next) {
    if (req.user.role !== 'owner') return next(new HttpError(403, 'Hanya pemilik yang boleh mengakses'));
    next();
  }
  function startSession(res, userId) {
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions(token,user_id,created_at) VALUES(?,?,?)').run(token, userId, new Date().toISOString());
    res.setHeader('Set-Cookie', `sid=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`);
    return token;
  }

  // Simple brute-force protection for PIN login (per user id)
  const failed = new Map();
  function checkLock(userId) {
    const f = failed.get(userId);
    if (f && f.until > Date.now()) {
      throw new HttpError(429, `Terlalu banyak percobaan. Coba lagi dalam ${Math.ceil((f.until - Date.now()) / 1000)} detik`);
    }
  }
  function registerFail(userId) {
    const f = failed.get(userId) || { count: 0, until: 0 };
    f.count += 1;
    if (f.count >= 5) { f.until = Date.now() + 60_000; f.count = 0; }
    failed.set(userId, f);
  }

  const api = express.Router();

  api.get('/status', (_req, res) => {
    res.json({ needsSetup: userCount() === 0, shopName: getSetting('shop_name', 'Es Teh'), today: localParts().date });
  });

  api.post('/setup', (req, res) => {
    if (userCount() > 0) throw new HttpError(400, 'Aplikasi sudah disiapkan');
    const name = cleanText(req.body.name, 40);
    const shopName = cleanText(req.body.shopName, 60) || 'Es Teh';
    const { pin } = req.body;
    if (!name) throw new HttpError(400, 'Nama wajib diisi');
    if (!validPin(pin)) throw new HttpError(400, 'PIN harus 4–6 angka');
    const id = tx(() => {
      setSetting('shop_name', shopName);
      const r = db.prepare('INSERT INTO users(name,role,pin_hash,created_at) VALUES(?,?,?,?)')
        .run(name, 'owner', hashPin(pin), new Date().toISOString());
      if (req.body.sampleMenu) {
        const ins = db.prepare('INSERT INTO products(name,category,price,created_at) VALUES(?,?,?,?)');
        const ts = new Date().toISOString();
        [
          ['Es Teh Original', 'Es Teh', 3000], ['Es Teh Manis Jumbo', 'Es Teh', 5000],
          ['Es Teh Lemon', 'Es Teh Rasa', 6000], ['Es Teh Leci', 'Es Teh Rasa', 7000],
          ['Es Teh Markisa', 'Es Teh Rasa', 7000], ['Es Teh Apel', 'Es Teh Rasa', 7000],
          ['Thai Tea', 'Milk Tea', 8000], ['Green Tea Milk', 'Milk Tea', 9000],
          ['Teh Susu Jumbo', 'Milk Tea', 10000], ['Topping Boba', 'Topping', 3000],
          ['Topping Jelly', 'Topping', 2000],
        ].forEach(([n, c, p]) => ins.run(n, c, p, ts));
      }
      return Number(r.lastInsertRowid);
    });
    const token = startSession(res, id);
    res.json({ token, user: { id, name, role: 'owner' } });
  });

  api.get('/login-users', (_req, res) => {
    res.json(db.prepare('SELECT id, name, role FROM users WHERE active = 1 ORDER BY role DESC, name').all());
  });

  api.post('/login', (req, res) => {
    const userId = toInt(req.body.userId);
    checkLock(userId);
    const u = db.prepare('SELECT * FROM users WHERE id = ? AND active = 1').get(userId);
    if (!u || !verifyPin(String(req.body.pin || ''), u.pin_hash)) {
      registerFail(userId);
      throw new HttpError(401, 'PIN salah');
    }
    failed.delete(userId);
    const token = startSession(res, u.id);
    res.json({ token, user: { id: u.id, name: u.name, role: u.role } });
  });

  api.post('/logout', auth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
    res.setHeader('Set-Cookie', 'sid=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    res.json({ ok: true });
  });

  api.get('/me', auth, (req, res) => {
    res.json({ user: req.user, shopName: getSetting('shop_name', 'Es Teh'), today: localParts().date });
  });

  // ---------- settings ----------
  api.put('/settings', auth, ownerOnly, (req, res) => {
    const shopName = cleanText(req.body.shopName, 60);
    if (!shopName) throw new HttpError(400, 'Nama usaha wajib diisi');
    setSetting('shop_name', shopName);
    res.json({ shopName });
  });

  api.put('/me/pin', auth, (req, res) => {
    const u = db.prepare('SELECT pin_hash FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPin(String(req.body.oldPin || ''), u.pin_hash)) throw new HttpError(400, 'PIN lama salah');
    if (!validPin(req.body.newPin)) throw new HttpError(400, 'PIN baru harus 4–6 angka');
    db.prepare('UPDATE users SET pin_hash = ? WHERE id = ?').run(hashPin(req.body.newPin), req.user.id);
    res.json({ ok: true });
  });

  // ---------- products ----------
  api.get('/products', auth, (req, res) => {
    const all = req.query.all === '1' && req.user.role === 'owner';
    const rows = db.prepare(`SELECT id, name, category, price, active FROM products
      ${all ? '' : 'WHERE active = 1'} ORDER BY category, price, name`).all();
    res.json(rows);
  });

  function productInput(body) {
    const name = cleanText(body.name, 60);
    const category = cleanText(body.category, 40) || 'Lainnya';
    const price = toInt(body.price);
    if (!name) throw new HttpError(400, 'Nama menu wajib diisi');
    if (!(price >= 0 && price <= 10_000_000)) throw new HttpError(400, 'Harga tidak valid');
    return { name, category, price };
  }
  api.post('/products', auth, ownerOnly, (req, res) => {
    const p = productInput(req.body);
    const r = db.prepare('INSERT INTO products(name,category,price,created_at) VALUES(?,?,?,?)')
      .run(p.name, p.category, p.price, new Date().toISOString());
    res.status(201).json({ id: Number(r.lastInsertRowid), ...p, active: 1 });
  });
  api.put('/products/:id', auth, ownerOnly, (req, res) => {
    const id = toInt(req.params.id);
    const p = productInput(req.body);
    const active = req.body.active === false || req.body.active === 0 ? 0 : 1;
    const r = db.prepare('UPDATE products SET name=?, category=?, price=?, active=? WHERE id=?')
      .run(p.name, p.category, p.price, active, id);
    if (!r.changes) throw new HttpError(404, 'Menu tidak ditemukan');
    res.json({ id, ...p, active });
  });

  // ---------- users ----------
  api.get('/users', auth, ownerOnly, (_req, res) => {
    res.json(db.prepare('SELECT id, name, role, active, created_at FROM users ORDER BY role DESC, name').all());
  });
  api.post('/users', auth, ownerOnly, (req, res) => {
    const name = cleanText(req.body.name, 40);
    const role = req.body.role === 'owner' ? 'owner' : 'kasir';
    if (!name) throw new HttpError(400, 'Nama wajib diisi');
    if (!validPin(req.body.pin)) throw new HttpError(400, 'PIN harus 4–6 angka');
    const r = db.prepare('INSERT INTO users(name,role,pin_hash,created_at) VALUES(?,?,?,?)')
      .run(name, role, hashPin(req.body.pin), new Date().toISOString());
    res.status(201).json({ id: Number(r.lastInsertRowid), name, role, active: 1 });
  });
  api.put('/users/:id', auth, ownerOnly, (req, res) => {
    const id = toInt(req.params.id);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!u) throw new HttpError(404, 'Pengguna tidak ditemukan');
    const name = cleanText(req.body.name, 40) || u.name;
    const active = req.body.active === undefined ? u.active : (req.body.active ? 1 : 0);
    if (id === req.user.id && !active) throw new HttpError(400, 'Tidak bisa menonaktifkan akun sendiri');
    let pinHash = u.pin_hash;
    if (req.body.pin) {
      if (!validPin(req.body.pin)) throw new HttpError(400, 'PIN harus 4–6 angka');
      pinHash = hashPin(req.body.pin);
    }
    tx(() => {
      db.prepare('UPDATE users SET name=?, active=?, pin_hash=? WHERE id=?').run(name, active, pinHash, id);
      if (!active || req.body.pin) db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(id, req.token);
    });
    res.json({ id, name, role: u.role, active });
  });

  // ---------- transactions ----------
  function loadItems(ids) {
    if (!ids.length) return new Map();
    const rows = db.prepare(`SELECT transaction_id, product_name, price, qty, subtotal FROM transaction_items
      WHERE transaction_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids);
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r.transaction_id)) m.set(r.transaction_id, []);
      m.get(r.transaction_id).push({ name: r.product_name, price: r.price, qty: r.qty, subtotal: r.subtotal });
    }
    return m;
  }
  const TRX_SELECT = `SELECT t.id, t.code, t.created_at, t.local_date, t.local_time, t.total, t.item_count,
      t.payment_method, t.cash_received, t.note, t.status, t.void_reason, t.voided_at, t.closing_id,
      t.user_id, u.name AS kasir, vu.name AS voided_by_name
    FROM transactions t JOIN users u ON u.id = t.user_id LEFT JOIN users vu ON vu.id = t.voided_by`;
  function withItems(rows) {
    const items = loadItems(rows.map((r) => r.id));
    return rows.map((r) => ({ ...r, items: items.get(r.id) || [] }));
  }

  api.post('/transactions', auth, (req, res) => {
    const items = Array.isArray(req.body.items) ? req.body.items : [];
    if (!items.length) throw new HttpError(400, 'Keranjang masih kosong');
    if (items.length > 100) throw new HttpError(400, 'Terlalu banyak item');
    const method = PAYMENT_METHODS.includes(req.body.paymentMethod) ? req.body.paymentMethod : null;
    if (!method) throw new HttpError(400, 'Metode pembayaran tidak valid');

    const getProduct = db.prepare('SELECT id, name, category, price FROM products WHERE id = ? AND active = 1');
    const merged = new Map();
    for (const it of items) {
      const pid = toInt(it.productId);
      const qty = toInt(it.qty);
      if (!(qty >= 1 && qty <= 999)) throw new HttpError(400, 'Jumlah item tidak valid');
      merged.set(pid, (merged.get(pid) || 0) + qty);
    }
    const lines = [];
    for (const [pid, qty] of merged) {
      const p = getProduct.get(pid);
      if (!p) throw new HttpError(400, 'Ada menu yang sudah tidak tersedia, muat ulang halaman');
      lines.push({ ...p, qty, subtotal: p.price * qty });
    }
    const total = lines.reduce((s, l) => s + l.subtotal, 0);
    const itemCount = lines.reduce((s, l) => s + l.qty, 0);
    let cash = null;
    if (method === 'tunai') {
      cash = req.body.cashReceived === undefined || req.body.cashReceived === null || req.body.cashReceived === ''
        ? total : toInt(req.body.cashReceived);
      if (!(cash >= total)) throw new HttpError(400, 'Uang diterima kurang dari total');
    }
    const note = cleanText(req.body.note, 140) || null;
    const d = now();
    const { date, time } = localParts(d);

    const result = tx(() => {
      const seq = db.prepare('SELECT COUNT(*) AS c FROM transactions WHERE local_date = ?').get(date).c + 1;
      const code = `TRX-${date.replace(/-/g, '')}-${String(seq).padStart(3, '0')}`;
      const r = db.prepare(`INSERT INTO transactions(code,user_id,created_at,local_date,local_time,total,item_count,payment_method,cash_received,note)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(code, req.user.id, d.toISOString(), date, time, total, itemCount, method, cash, note);
      const tid = Number(r.lastInsertRowid);
      const insItem = db.prepare(`INSERT INTO transaction_items(transaction_id,product_id,product_name,category,price,qty,subtotal)
        VALUES(?,?,?,?,?,?,?)`);
      for (const l of lines) insItem.run(tid, l.id, l.name, l.category, l.price, l.qty, l.subtotal);
      return tid;
    });
    const row = withItems([db.prepare(`${TRX_SELECT} WHERE t.id = ?`).get(result)])[0];
    res.status(201).json(row);
  });

  api.get('/transactions', auth, (req, res) => {
    const today = localParts().date;
    let from = isDate(req.query.from) ? req.query.from : today;
    let to = isDate(req.query.to) ? req.query.to : from;
    const where = ['t.local_date BETWEEN ? AND ?'];
    const args = [from, to];
    if (req.user.role !== 'owner') {
      // Kasir hanya melihat transaksinya sendiri hari ini
      where[0] = 't.local_date = ?';
      args.splice(0, 2, today);
      where.push('t.user_id = ?');
      args.push(req.user.id);
    } else if (req.query.userId) {
      where.push('t.user_id = ?');
      args.push(toInt(req.query.userId));
    }
    if (req.query.status === 'paid' || req.query.status === 'void') {
      where.push('t.status = ?');
      args.push(req.query.status);
    }
    const rows = db.prepare(`${TRX_SELECT} WHERE ${where.join(' AND ')} ORDER BY t.id DESC LIMIT 2000`).all(...args);
    res.json(withItems(rows));
  });

  api.post('/transactions/:id/void', auth, (req, res) => {
    const id = toInt(req.params.id);
    const reason = cleanText(req.body.reason, 140);
    if (!reason) throw new HttpError(400, 'Alasan pembatalan wajib diisi');
    const t = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    if (!t) throw new HttpError(404, 'Transaksi tidak ditemukan');
    if (t.status === 'void') throw new HttpError(400, 'Transaksi sudah dibatalkan');
    if (req.user.role !== 'owner') {
      if (t.user_id !== req.user.id || t.local_date !== localParts().date) {
        throw new HttpError(403, 'Kasir hanya bisa membatalkan transaksinya sendiri di hari yang sama');
      }
      if (t.closing_id) throw new HttpError(403, 'Transaksi sudah masuk tutup kasir. Minta pemilik untuk membatalkan');
    }
    db.prepare("UPDATE transactions SET status='void', void_reason=?, voided_by=?, voided_at=? WHERE id=?")
      .run(reason, req.user.id, new Date().toISOString(), id);
    res.json(withItems([db.prepare(`${TRX_SELECT} WHERE t.id = ?`).get(id)])[0]);
  });

  // ---------- kasir: ringkasan shift & tutup kasir ----------
  function openShift(userId) {
    const s = db.prepare(`SELECT
        COUNT(*) AS trx_count,
        COALESCE(SUM(total),0) AS total_sales,
        COALESCE(SUM(CASE WHEN payment_method='tunai' THEN total END),0) AS cash_sales,
        COALESCE(SUM(CASE WHEN payment_method='qris' THEN total END),0) AS qris,
        COALESCE(SUM(CASE WHEN payment_method='transfer' THEN total END),0) AS transfer,
        COALESCE(SUM(item_count),0) AS cups,
        MIN(local_date || ' ' || local_time) AS first_at
      FROM transactions WHERE user_id = ? AND status = 'paid' AND closing_id IS NULL`).get(userId);
    const e = db.prepare(`SELECT COUNT(*) AS expense_count, COALESCE(SUM(amount),0) AS expense_cash
      FROM expenses WHERE user_id = ? AND status = 'active' AND source = 'laci' AND closing_id IS NULL`).get(userId);
    // Uang tunai yang seharusnya ada di laci = penjualan tunai - pengeluaran yang dibayar dari laci
    return { ...s, ...e, cash: s.cash_sales - e.expense_cash };
  }

  api.get('/shift', auth, (req, res) => {
    const today = localParts().date;
    const s = openShift(req.user.id);
    const todayAll = db.prepare(`SELECT COUNT(*) AS trx_count, COALESCE(SUM(total),0) AS total_sales, COALESCE(SUM(item_count),0) AS cups
      FROM transactions WHERE user_id = ? AND status='paid' AND local_date = ?`).get(req.user.id, today);
    const closings = db.prepare('SELECT * FROM closings WHERE user_id = ? AND local_date = ? ORDER BY id DESC')
      .all(req.user.id, today);
    res.json({ open: s, today: todayAll, closings });
  });

  api.post('/closings', auth, (req, res) => {
    const actual = toInt(req.body.actualCash);
    if (!(actual >= 0)) throw new HttpError(400, 'Masukkan jumlah uang tunai di laci');
    const note = cleanText(req.body.note, 200) || null;
    const d = now();
    const { date, time } = localParts(d);
    const closing = tx(() => {
      const s = openShift(req.user.id);
      if (!s.trx_count && !s.expense_count) throw new HttpError(400, 'Belum ada transaksi untuk ditutup');
      const r = db.prepare(`INSERT INTO closings(user_id,created_at,local_date,local_time,trx_count,total_sales,cash_sales,expense_cash,expense_count,expected_cash,actual_cash,difference,note)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(req.user.id, d.toISOString(), date, time, s.trx_count, s.total_sales, s.cash_sales,
        s.expense_cash, s.expense_count, s.cash, actual, actual - s.cash, note);
      const cid = Number(r.lastInsertRowid);
      db.prepare("UPDATE transactions SET closing_id = ? WHERE user_id = ? AND closing_id IS NULL AND status = 'paid'").run(cid, req.user.id);
      db.prepare("UPDATE expenses SET closing_id = ? WHERE user_id = ? AND closing_id IS NULL AND status = 'active' AND source = 'laci'").run(cid, req.user.id);
      return db.prepare('SELECT * FROM closings WHERE id = ?').get(cid);
    });
    res.status(201).json(closing);
  });

  api.get('/closings', auth, ownerOnly, (req, res) => {
    const today = localParts().date;
    const from = isDate(req.query.from) ? req.query.from : today;
    const to = isDate(req.query.to) ? req.query.to : from;
    res.json(db.prepare(`SELECT c.*, u.name AS kasir FROM closings c JOIN users u ON u.id = c.user_id
      WHERE c.local_date BETWEEN ? AND ? ORDER BY c.id DESC`).all(from, to));
  });

  // ---------- pengeluaran ----------
  const EXP_SELECT = `SELECT e.id, e.created_at, e.local_date, e.local_time, e.category, e.description, e.amount, e.source,
      e.status, e.deleted_at, e.closing_id, e.user_id, u.name AS user_name, du.name AS deleted_by_name
    FROM expenses e JOIN users u ON u.id = e.user_id LEFT JOIN users du ON du.id = e.deleted_by`;

  api.get('/expenses', auth, (req, res) => {
    const today = localParts().date;
    if (req.user.role !== 'owner') {
      return res.json(db.prepare(`${EXP_SELECT} WHERE e.user_id = ? AND e.local_date = ? ORDER BY e.id DESC`).all(req.user.id, today));
    }
    const from = isDate(req.query.from) ? req.query.from : today;
    const to = isDate(req.query.to) ? req.query.to : from;
    res.json(db.prepare(`${EXP_SELECT} WHERE e.local_date BETWEEN ? AND ? ORDER BY e.local_date DESC, e.id DESC LIMIT 2000`).all(from, to));
  });

  api.post('/expenses', auth, (req, res) => {
    const category = cleanText(req.body.category, 40);
    const description = cleanText(req.body.description, 140) || null;
    const amount = toInt(req.body.amount);
    if (!category) throw new HttpError(400, 'Jenis pengeluaran wajib diisi');
    if (!(amount > 0 && amount <= 1_000_000_000)) throw new HttpError(400, 'Jumlah pengeluaran tidak valid');
    const owner = req.user.role === 'owner';
    // Kasir selalu membayar dari laci; pemilik boleh memilih (uang laci atau uang pribadi/rekening)
    const source = owner && req.body.source === 'pemilik' ? 'pemilik' : 'laci';
    const d = now();
    let { date, time } = localParts(d);
    if (owner && req.body.date !== undefined && req.body.date !== null && req.body.date !== '') {
      if (!isDate(req.body.date) || req.body.date > date) throw new HttpError(400, 'Tanggal tidak valid');
      if (req.body.date !== date && source === 'laci') throw new HttpError(400, 'Pengeluaran dari laci hanya bisa dicatat untuk hari ini');
      date = req.body.date;
    }
    const r = db.prepare(`INSERT INTO expenses(user_id,created_at,local_date,local_time,category,description,amount,source)
      VALUES(?,?,?,?,?,?,?,?)`).run(req.user.id, d.toISOString(), date, time, category, description, amount, source);
    res.status(201).json(db.prepare(`${EXP_SELECT} WHERE e.id = ?`).get(Number(r.lastInsertRowid)));
  });

  api.post('/expenses/:id/delete', auth, (req, res) => {
    const id = toInt(req.params.id);
    const e = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
    if (!e || e.status !== 'active') throw new HttpError(404, 'Pengeluaran tidak ditemukan');
    if (req.user.role !== 'owner') {
      if (e.user_id !== req.user.id || e.local_date !== localParts().date) {
        throw new HttpError(403, 'Kasir hanya bisa menghapus pengeluarannya sendiri di hari yang sama');
      }
      if (e.closing_id) throw new HttpError(403, 'Pengeluaran sudah masuk tutup kasir. Minta pemilik untuk menghapus');
    }
    db.prepare("UPDATE expenses SET status='deleted', deleted_by=?, deleted_at=? WHERE id=?").run(req.user.id, new Date().toISOString(), id);
    res.json(db.prepare(`${EXP_SELECT} WHERE e.id = ?`).get(id));
  });

  api.get('/expense-categories', auth, (_req, res) => {
    const used = db.prepare(`SELECT category, COUNT(*) AS c FROM expenses WHERE status='active' GROUP BY category ORDER BY c DESC LIMIT 30`).all().map((r) => r.category);
    const defaults = ['Bahan baku (teh, gula, sirup)', 'Es batu', 'Cup, sedotan & plastik', 'Gas / listrik / air', 'Gaji karyawan', 'Sewa tempat', 'Peralatan', 'Lain-lain'];
    res.json([...new Set([...used, ...defaults])]);
  });

  // ---------- reports (owner) ----------
  function shiftDate(dateStr, days) {
    const d = new Date(`${dateStr}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  }
  function monthRange(y, m) { // m 1-12
    const start = `${y}-${String(m).padStart(2, '0')}-01`;
    const end = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    return [start, end];
  }
  const sumStmt = db.prepare(`SELECT COUNT(*) AS trx_count, COALESCE(SUM(total),0) AS total, COALESCE(SUM(item_count),0) AS cups
    FROM transactions WHERE status='paid' AND local_date BETWEEN ? AND ?`);
  const expStmt = db.prepare(`SELECT COUNT(*) AS expense_count, COALESCE(SUM(amount),0) AS expense
    FROM expenses WHERE status='active' AND local_date BETWEEN ? AND ?`);
  const sumRange = (a, b) => {
    const s = sumStmt.get(a, b);
    const e = expStmt.get(a, b);
    return { from: a, to: b, ...s, ...e, profit: s.total - e.expense };
  };

  api.get('/reports/summary', auth, ownerOnly, (_req, res) => {
    const today = localParts().date;
    const y = Number(today.slice(0, 4));
    const m = Number(today.slice(5, 7));
    const [ms, me] = monthRange(y, m);
    const [lms, lme] = m === 1 ? monthRange(y - 1, 12) : monthRange(y, m - 1);
    const yesterday = shiftDate(today, -1);
    const voidToday = db.prepare(`SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS total FROM transactions
      WHERE status='void' AND local_date = ?`).get(today);
    const kasirToday = db.prepare(`SELECT u.id, u.name, COUNT(t.id) AS trx_count, COALESCE(SUM(t.total),0) AS total,
        MAX(t.local_time) AS last_time
      FROM transactions t JOIN users u ON u.id = t.user_id
      WHERE t.status='paid' AND t.local_date = ? GROUP BY u.id ORDER BY total DESC`).all(today);
    res.json({
      today: sumRange(today, today),
      yesterday: sumRange(yesterday, yesterday),
      month: sumRange(ms, me),
      lastMonth: sumRange(lms, lme),
      year: sumRange(`${y}-01-01`, `${y}-12-31`),
      lastYear: sumRange(`${y - 1}-01-01`, `${y - 1}-12-31`),
      voidToday,
      kasirToday,
      last7: dailySeries(shiftDate(today, -6), today),
    });
  });

  function seriesData(keyExpr, from, to) {
    const sales = db.prepare(`SELECT ${keyExpr} AS key, COUNT(*) AS trx_count, SUM(total) AS total, SUM(item_count) AS cups
      FROM transactions WHERE status='paid' AND local_date BETWEEN ? AND ? GROUP BY key`).all(from, to);
    const exp = db.prepare(`SELECT ${keyExpr} AS key, SUM(amount) AS expense
      FROM expenses WHERE status='active' AND local_date BETWEEN ? AND ? GROUP BY key`).all(from, to);
    const salesMap = new Map(sales.map((r) => [r.key, r]));
    const expMap = new Map(exp.map((r) => [r.key, r.expense]));
    return (key) => {
      const s = salesMap.get(key) || { key, trx_count: 0, total: 0, cups: 0 };
      const expense = expMap.get(key) || 0;
      return { ...s, expense, profit: s.total - expense };
    };
  }
  function dailySeries(from, to) {
    const get = seriesData('local_date', from, to);
    const out = [];
    for (let d = from, i = 0; d <= to && i < 400; d = shiftDate(d, 1), i++) out.push(get(d));
    return out;
  }
  function monthlySeries(from, to) {
    const get = seriesData('substr(local_date,1,7)', from, to);
    const out = [];
    let [y, m] = from.slice(0, 7).split('-').map(Number);
    const endKey = to.slice(0, 7);
    for (let i = 0; i < 240; i++) {
      const key = `${y}-${String(m).padStart(2, '0')}`;
      if (key > endKey) break;
      out.push(get(key));
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }

  api.get('/reports/range', auth, ownerOnly, (req, res) => {
    const today = localParts().date;
    const from = isDate(req.query.from) ? req.query.from : today;
    const to = isDate(req.query.to) ? req.query.to : from;
    if (from > to) throw new HttpError(400, 'Tanggal awal harus sebelum tanggal akhir');
    const group = req.query.group === 'month' ? 'month' : 'day';
    const series = group === 'month' ? monthlySeries(from, to) : dailySeries(from, to);
    const products = db.prepare(`SELECT i.product_name AS name, i.category, SUM(i.qty) AS qty, SUM(i.subtotal) AS total
      FROM transaction_items i JOIN transactions t ON t.id = i.transaction_id
      WHERE t.status='paid' AND t.local_date BETWEEN ? AND ? GROUP BY i.product_name, i.category ORDER BY total DESC`).all(from, to);
    const categories = db.prepare(`SELECT i.category AS name, SUM(i.qty) AS qty, SUM(i.subtotal) AS total
      FROM transaction_items i JOIN transactions t ON t.id = i.transaction_id
      WHERE t.status='paid' AND t.local_date BETWEEN ? AND ? GROUP BY i.category ORDER BY total DESC`).all(from, to);
    const kasir = db.prepare(`SELECT u.name, COUNT(*) AS trx_count, SUM(t.total) AS total, SUM(t.item_count) AS cups
      FROM transactions t JOIN users u ON u.id = t.user_id
      WHERE t.status='paid' AND t.local_date BETWEEN ? AND ? GROUP BY u.id ORDER BY total DESC`).all(from, to);
    const payments = db.prepare(`SELECT payment_method AS name, COUNT(*) AS trx_count, SUM(total) AS total
      FROM transactions WHERE status='paid' AND local_date BETWEEN ? AND ? GROUP BY payment_method ORDER BY total DESC`).all(from, to);
    const hours = db.prepare(`SELECT CAST(substr(local_time,1,2) AS INTEGER) AS hour, COUNT(*) AS trx_count, SUM(total) AS total
      FROM transactions WHERE status='paid' AND local_date BETWEEN ? AND ? GROUP BY hour ORDER BY hour`).all(from, to);
    const voids = db.prepare(`SELECT COUNT(*) AS trx_count, COALESCE(SUM(total),0) AS total
      FROM transactions WHERE status='void' AND local_date BETWEEN ? AND ?`).get(from, to);
    const closing = db.prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(difference),0) AS difference,
        COALESCE(SUM(CASE WHEN difference < 0 THEN difference END),0) AS shortage
      FROM closings WHERE local_date BETWEEN ? AND ?`).get(from, to);
    const expenseCategories = db.prepare(`SELECT category AS name, COUNT(*) AS count, SUM(amount) AS total
      FROM expenses WHERE status='active' AND local_date BETWEEN ? AND ? GROUP BY category ORDER BY total DESC`).all(from, to);
    res.json({ from, to, group, summary: sumRange(from, to), series, products, categories, kasir, payments, hours, voids, closing, expenseCategories });
  });

  api.get('/expenses/export.csv', auth, ownerOnly, (req, res) => {
    const today = localParts().date;
    const from = isDate(req.query.from) ? req.query.from : today;
    const to = isDate(req.query.to) ? req.query.to : from;
    const rows = db.prepare(`${EXP_SELECT} WHERE e.local_date BETWEEN ? AND ? AND e.status = 'active' ORDER BY e.local_date, e.id`).all(from, to);
    const lines = [['Tanggal', 'Jam', 'Dicatat oleh', 'Jenis', 'Keterangan', 'Jumlah', 'Sumber uang'].join(',')];
    for (const r of rows) {
      lines.push([r.local_date, r.local_time, r.user_name, r.category, r.description, r.amount,
        r.source === 'laci' ? 'Laci kasir' : 'Uang pemilik'].map(csvEsc).join(','));
    }
    sendCsv(res, `pengeluaran_${from}_sd_${to}.csv`, lines);
  });

  api.get('/reports/export.csv', auth, ownerOnly, (req, res) => {
    const today = localParts().date;
    const from = isDate(req.query.from) ? req.query.from : today;
    const to = isDate(req.query.to) ? req.query.to : from;
    const rows = withItems(db.prepare(`${TRX_SELECT} WHERE t.local_date BETWEEN ? AND ? ORDER BY t.id`).all(from, to));
    const esc = csvEsc;
    const lines = [['Kode', 'Tanggal', 'Jam', 'Kasir', 'Menu', 'Harga', 'Jumlah', 'Subtotal', 'Total Transaksi', 'Pembayaran', 'Status', 'Alasan Batal'].join(',')];
    for (const r of rows) {
      for (const it of r.items) {
        lines.push([r.code, r.local_date, r.local_time, r.kasir, it.name, it.price, it.qty, it.subtotal, r.total,
          r.payment_method, r.status === 'paid' ? 'Lunas' : 'Batal', r.void_reason].map(esc).join(','));
      }
    }
    sendCsv(res, `penjualan_${from}_sd_${to}.csv`, lines);
  });

  app.use('/api', api);
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Tidak ditemukan')));
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Terjadi kesalahan di server' : err.message });
  });

  return app;
}

module.exports = { createApp, hashPin, verifyPin };
