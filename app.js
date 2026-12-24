'use strict';
/* Kasir Es Teh — frontend (tanpa build step) */

// ---------- utilities ----------
const $root = document.getElementById('root');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = (n) => 'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');
const rpShort = (n) => {
  n = Number(n) || 0;
  if (n >= 1e9) return (n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' M';
  if (n >= 1e6) return (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt';
  if (n >= 1e3) return (n / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 }) + ' rb';
  return String(n);
};
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const fmtDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${BULAN[m - 1]} ${y}`; };
const fmtDateDay = (d) => { const [y, m, dd] = d.split('-').map(Number); const wd = new Date(Date.UTC(y, m - 1, dd)).getUTCDay(); return `${HARI[wd]}, ${dd} ${BULAN[m - 1]}`; };
const fmtMonth = (k) => { const [y, m] = k.split('-').map(Number); return `${BULAN_PANJANG[m - 1]} ${y}`; };
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const lastDayOfMonth = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
const PAY_LABEL = { tunai: 'Tunai', qris: 'QRIS', transfer: 'Transfer' };
const initials = (name) => name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

function pctDelta(cur, prev) {
  if (!prev) return cur ? '<span class="muted">baru</span>' : '<span class="muted">–</span>';
  const p = ((cur - prev) / prev) * 100;
  const cls = p >= 0 ? 'delta-up' : 'delta-down';
  return `<span class="${cls}">${p >= 0 ? '▲' : '▼'} ${Math.abs(p).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%</span>`;
}

// ---------- koneksi ke Supabase ----------
// Semua data disimpan di Supabase dan diakses lewat fungsi public.kasir_* (lihat supabase.sql).
const STORE = { token: 'esteh.token', user: 'esteh.user', products: 'esteh.products', queue: 'esteh.antrean', meta: 'esteh.meta' };
const loadLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const saveLS = (k, v) => { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); };

class OfflineError extends Error {}
const configured = () => typeof AWAN === 'object' && /^https?:\/\//.test(AWAN.url || '') && !!AWAN.key && !/GANTI/i.test(AWAN.url + AWAN.key);
let sb = null;
function client() {
  if (!sb) {
    sb = window.supabase.createClient(AWAN.url, AWAN.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return sb;
}

// rpc('summary', {...}) memanggil public.kasir_summary dengan token sesi otomatis
async function rpc(fn, args = {}, { auth = true } = {}) {
  const params = auth ? { p_token: loadLS(STORE.token, null), ...args } : args;
  let res;
  try { res = await client().rpc('kasir_' + fn, params); } catch (e) { throw new OfflineError('Tidak ada koneksi internet'); }
  if (res.error) {
    if (!res.status || /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(res.error.message || '')) {
      throw new OfflineError('Tidak ada koneksi internet');
    }
    if (res.error.hint === 'login') {
      saveLS(STORE.token, null); saveLS(STORE.user, null);
      if (state.user) { state.user = null; render(); }
    }
    throw new Error(res.error.message || 'Terjadi kesalahan');
  }
  return res.data;
}

// ---------- antrean transaksi offline ----------
// Jika internet putus saat kasir menekan "Bayar", transaksi disimpan di HP lalu dikirim otomatis saat online.
const uuid = () => (crypto.randomUUID ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16)));
const queue = () => loadLS(STORE.queue, []);
const myQueue = () => queue().filter((q) => state.user && q.user_id === state.user.id);
let flushing = null;
function flushQueue() {
  if (flushing) return flushing;
  flushing = (async () => {
    let sent = 0;
    for (const q of myQueue()) {
      if (q.error) continue;
      try {
        await rpc('create_transaction', { p_items: q.items, p_payment_method: q.payment_method, p_cash_received: q.cash_received, p_note: null, p_client_id: q.client_id, p_client_time: q.client_time });
        saveLS(STORE.queue, queue().filter((x) => x.client_id !== q.client_id));
        sent++;
      } catch (e) {
        if (e instanceof OfflineError || !state.user) break;
        saveLS(STORE.queue, queue().map((x) => (x.client_id === q.client_id ? { ...x, error: e.message } : x)));
      }
    }
    if (sent) toast(`${sent} transaksi offline berhasil dikirim`);
    updateOfflineBar();
    return sent;
  })().finally(() => { flushing = null; });
  return flushing;
}
function updateOfflineBar() {
  let bar = document.getElementById('offlinebar');
  const pending = myQueue();
  const msg = !navigator.onLine ? `📴 Sedang offline${pending.length ? ` · ${pending.length} transaksi menunggu dikirim` : ' · transaksi tetap bisa dicatat'}`
    : pending.some((q) => q.error) ? '⚠ Ada transaksi offline yang ditolak server. Buka Riwayat.'
      : pending.length ? `⏳ Mengirim ${pending.length} transaksi offline…` : '';
  if (!msg || !state.user) { bar?.remove(); return; }
  const main = document.getElementById('view');
  if (!main) { bar?.remove(); return; }
  if (!bar || bar.nextElementSibling !== main) {
    bar?.remove();
    bar = document.createElement('a'); bar.id = 'offlinebar'; bar.className = 'offlinebar'; bar.href = '#/riwayat';
    main.before(bar); // di atas isi halaman, tidak menutupi tombol apa pun
  }
  bar.textContent = msg;
}
window.addEventListener('online', () => { updateOfflineBar(); flushQueue(); });
window.addEventListener('offline', updateOfflineBar);
setInterval(() => { if (state.user && myQueue().some((q) => !q.error)) flushQueue(); }, 30000);

// ---------- unduh CSV (dibuat di HP/komputer, tidak perlu server) ----------
function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+$/.test(s)) s = "'" + s; // cegah rumus berbahaya saat dibuka di Excel
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function downloadCsv(filename, rows) {
  const text = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function exportSales(from, to) {
  const list = (await rpc('transactions', { p_from: from, p_to: to, p_user_id: null, p_status: null, p_limit: 50000 })).reverse();
  const rows = [['Kode', 'Tanggal', 'Jam', 'Kasir', 'Menu', 'Harga', 'Jumlah', 'Subtotal', 'HPP per item', 'HPP total', 'Laba kotor', 'Total Transaksi', 'Pembayaran', 'Status', 'Alasan Batal']];
  for (const t of list) for (const i of t.items) {
    const hpp = i.cost === null || i.cost === undefined ? null : i.cost * i.qty;
    rows.push([t.code, t.local_date, t.local_time, t.kasir, i.name, i.price, i.qty, i.subtotal, i.cost ?? '', hpp ?? '', hpp === null ? '' : i.subtotal - hpp,
      t.total, t.payment_method, t.status === 'paid' ? 'Lunas' : 'Batal', t.void_reason]);
  }
  downloadCsv(`penjualan_${from}_sd_${to}.csv`, rows);
}
async function exportExpenses(from, to) {
  const list = (await rpc('expenses', { p_from: from, p_to: to })).filter((e) => e.status === 'active').reverse();
  const rows = [['Tanggal', 'Jam', 'Dicatat oleh', 'Arah', 'Jenis', 'Kategori', 'Keterangan', 'Jumlah', 'Sumber uang']];
  for (const e of list) {
    rows.push([e.local_date, e.local_time, e.user_name, isIn(e) ? 'Masuk' : 'Keluar', KIND[e.kind] || e.kind, e.category, e.description, e.amount,
      isIn(e) ? '' : e.source === 'laci' ? 'Laci kasir' : 'Uang pemilik']);
  }
  downloadCsv(`kas_${from}_sd_${to}.csv`, rows);
}
function bindCsv(el, selector, fn) {
  el.querySelectorAll(selector).forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await fn(b.dataset.from, b.dataset.to); } catch (e) { fail(e); } finally { b.disabled = false; }
  }));
}

function toast(msg, isErr = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), isErr ? 4000 : 2500);
}
const fail = (e) => toast(e.message || String(e), true);

function modal(html, onMount) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => bg.remove();
  bg.addEventListener('click', (e) => { if (e.target === bg || e.target.closest('[data-close]')) close(); });
  document.body.appendChild(bg);
  const first = bg.querySelector('input, select, textarea');
  if (first) first.focus();
  if (onMount) onMount(bg.querySelector('.modal'), close);
  return close;
}

function promptModal({ title, label, placeholder = '', okText = 'Simpan', danger = false }) {
  return new Promise((resolve) => {
    modal(`<h2>${esc(title)}</h2>
      <form class="stack">
        <label class="field">${esc(label)}<input type="text" name="v" placeholder="${esc(placeholder)}" required maxlength="140"></label>
        <div class="actions"><button type="button" class="btn" data-close>Batal</button>
        <button class="btn ${danger ? 'danger' : 'primary'}">${esc(okText)}</button></div>
      </form>`, (m, close) => {
      m.querySelector('[data-close]').addEventListener('click', () => resolve(null));
      m.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault();
        resolve(m.querySelector('input').value.trim());
        close();
      });
    });
  });
}

// ---------- state & routing ----------
const state = {
  status: null,
  user: null,
  shopName: 'Es Teh',
  today: null,
  products: [],
  cart: new Map(), // productId -> qty
  category: 'Semua',
  payMethod: 'tunai',
  cash: '',
  cartOpen: false,
};

// [rute, ikon, label, opsi] — opsi.mobile: false = tidak tampil di navigasi bawah HP (dibuka lewat "Lainnya")
const OWNER_NAV = [
  ['dashboard', '📊', 'Dashboard'], ['kasir', '🧾', 'Kasir'], ['laporan', '📈', 'Laporan'],
  ['transaksi', '📋', 'Transaksi'], ['pengeluaran', '💸', 'Pengeluaran', { mobileLabel: 'Biaya' }],
  ['menu', '🥤', 'Menu', { mobile: false }], ['bahan', '🧮', 'Bahan & HPP', { mobile: false }], ['karyawan', '👥', 'Karyawan', { mobile: false }],
  ['akun', '⚙️', 'Akun', { mobileLabel: 'Lainnya', mobileActive: ['menu', 'bahan', 'karyawan'] }],
  ['riwayat', '🕘', 'Riwayat', { hidden: true }], // dibuka dari pemberitahuan transaksi offline
];
const KASIR_NAV = [
  ['kasir', '🧾', 'Kasir'], ['riwayat', '🕘', 'Riwayat'], ['pengeluaran', '💸', 'Pengeluaran'],
  ['tutup', '💰', 'Tutup Kasir'], ['akun', '⚙️', 'Akun'],
];
const route = () => (location.hash.replace(/^#\/?/, '').split('?')[0] || '');
const go = (r) => { if (route() === r) render(); else location.hash = '#/' + r; };
window.addEventListener('hashchange', render);

function applyMe(me) {
  state.user = me.user;
  state.today = me.today;
  state.shopName = me.shopName;
  state.timezone = me.timezone;
  saveLS(STORE.user, me.user);
  saveLS(STORE.meta, { shopName: me.shopName, today: me.today, timezone: me.timezone });
}

// tanggal hari ini menurut zona waktu toko (dipakai saat offline)
function localToday() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: state.timezone || 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch { return new Date().toISOString().slice(0, 10); }
}

async function boot() {
  if (!configured()) {
    $root.innerHTML = `<div class="auth-wrap"><div class="auth card stack"><h2>Aplikasi belum terhubung ke Supabase</h2>
      <p class="muted">Buka file <code>konfigurasi.js</code> lalu isi alamat (Project URL) dan kunci <em>publishable</em> dari proyek Supabase Anda. Langkah lengkapnya ada di PANDUAN.md.</p></div></div>`;
    return;
  }
  const meta = loadLS(STORE.meta, {});
  Object.assign(state, { shopName: meta.shopName || state.shopName, timezone: meta.timezone });
  try {
    state.status = await rpc('status', {}, { auth: false });
    state.shopName = state.status.shopName;
    state.timezone = state.status.timezone;
    if (!state.status.needsSetup && loadLS(STORE.token, null)) {
      try { applyMe(await rpc('me')); } catch (e) { if (e instanceof OfflineError) throw e; }
    }
  } catch (e) {
    const cached = loadLS(STORE.user, null);
    if (e instanceof OfflineError && cached && loadLS(STORE.token, null)) {
      // offline tapi pernah masuk di HP ini: kasir tetap bisa mencatat penjualan
      state.status = { needsSetup: false };
      state.user = cached;
      state.today = localToday();
      state.offline = true;
    } else {
      $root.innerHTML = `<div class="auth-wrap"><div class="auth card stack"><div class="alert bad">Tidak bisa terhubung ke Supabase: ${esc(e.message)}</div>
        <p class="muted small">Periksa koneksi internet, lalu muat ulang halaman. Jika masih gagal, periksa isi konfigurasi.js.</p>
        <button class="btn primary" onclick="location.reload()">Coba lagi</button></div></div>`;
      return;
    }
  }
  render();
  if (state.user) flushQueue();
}

function render() {
  document.title = state.shopName ? `${state.shopName} — Kasir` : 'Kasir Es Teh';
  if (state.status?.needsSetup) return renderSetup();
  if (!state.user) return renderLogin();
  const nav = state.user.role === 'owner' ? OWNER_NAV : KASIR_NAV;
  let r = route();
  if (!nav.some(([k]) => k === r)) { r = nav[0][0]; history.replaceState(null, '', '#/' + r); }
  const links = nav.filter(([, , , o]) => !o?.hidden).map(([k, ico, label]) => `<a href="#/${k}" class="${k === r ? 'active' : ''}"><span class="ico">${ico}</span><span>${label}</span></a>`).join('');
  const mobileLinks = nav.filter(([, , , o]) => !o || (o.mobile !== false && !o.hidden)).map(([k, ico, label, o = {}]) => {
    const active = k === r || (o.mobileActive || []).includes(r);
    return `<a href="#/${k}" class="${active ? 'active' : ''}"><span class="ico">${ico}</span><span>${o.mobileLabel || label}</span></a>`;
  }).join('');
  $root.innerHTML = `
    <div class="app">
      <aside class="sidebar">
        <div class="brand"><div class="brand-logo">🧋</div><div>${esc(state.shopName)}</div></div>
        <nav class="nav">${links}</nav>
        <div class="who">Masuk sebagai<br><strong>${esc(state.user.name)}</strong> · ${state.user.role === 'owner' ? 'Pemilik' : 'Kasir'}</div>
      </aside>
      <div style="flex:1;min-width:0">
        <header class="topbar">
          <div class="brand"><div class="brand-logo">🧋</div><div>${esc(state.shopName)}</div></div>
          <div class="small muted">${esc(state.user.name)}</div>
        </header>
        <main class="main" id="view"></main>
      </div>
      <nav class="bottomnav">${mobileLinks}</nav>
    </div>`;
  const view = document.getElementById('view');
  const pages = { dashboard: pageDashboard, kasir: pageKasir, riwayat: pageRiwayat, tutup: pageTutup, laporan: pageLaporan, transaksi: pageTransaksi, pengeluaran: pagePengeluaran, menu: pageMenu, bahan: pageBahan, karyawan: pageKaryawan, akun: pageAkun };
  updateOfflineBar();
  // perbarui tanggal "hari ini" dari server (aplikasi bisa terbuka berhari-hari)
  rpc('me').then((me) => { applyMe(me); state.offline = false; })
    .catch((e) => {
      if (!(e instanceof OfflineError)) throw e;
      state.offline = true; state.today = localToday();
    })
    .then(() => { if (state.user) return pages[r](view); })
    .catch((e) => {
      if (e instanceof OfflineError) view.innerHTML = `<div class="empty card">📴 Halaman ini butuh internet. ${r === 'kasir' ? '' : 'Halaman <a href="#/kasir">Kasir</a> tetap bisa dipakai saat offline.'}</div>`;
      fail(e);
    });
}

// ---------- setup & login ----------
function renderSetup() {
  $root.innerHTML = `
    <div class="auth-wrap"><div class="auth card stack">
      <div class="brand"><div class="brand-logo">🧋</div><div>Selamat datang!</div></div>
      <p class="muted small" style="margin:0">Siapkan aplikasi kasir untuk usaha Anda. Akun pertama adalah akun <strong>Pemilik</strong> yang bisa melihat semua laporan.</p>
      <form class="stack" id="f">
        <label class="field">Kode pemasangan<input type="text" name="code" required maxlength="8" autocomplete="off" autocapitalize="characters" placeholder="8 huruf/angka dari SQL Editor" style="text-transform:uppercase;letter-spacing:.1em"></label>
        <div class="small muted" style="margin-top:-6px">Kode ini muncul di bagian <em>Results</em> setelah menjalankan <code>supabase.sql</code> di Supabase.</div>
        <label class="field">Nama usaha<input type="text" name="shopName" placeholder="mis. Es Teh Segar Jaya" required maxlength="60"></label>
        <label class="field">Nama Anda (pemilik)<input type="text" name="name" required maxlength="40"></label>
        <label class="field">PIN (4–6 angka)<input type="password" inputmode="numeric" name="pin" pattern="\\d{4,6}" required></label>
        <label class="field">Ulangi PIN<input type="password" inputmode="numeric" name="pin2" pattern="\\d{4,6}" required></label>
        <label class="check"><input type="checkbox" name="sampleMenu" checked> Isi dengan contoh menu es teh (bisa diubah nanti)</label>
        <button class="btn primary lg">Mulai</button>
      </form>
    </div></div>`;
  document.getElementById('f').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (f.get('pin') !== f.get('pin2')) return toast('PIN tidak sama', true);
    try {
      const r = await rpc('setup', { p_code: f.get('code'), p_shop_name: f.get('shopName'), p_name: f.get('name'), p_pin: f.get('pin'), p_sample_menu: !!f.get('sampleMenu') }, { auth: false });
      state.status.needsSetup = false;
      saveLS(STORE.token, r.token);
      applyMe(await rpc('me'));
      location.hash = '#/dashboard';
      render();
    } catch (err) { fail(err); }
  });
}

async function renderLogin() {
  let users = [];
  try { users = await rpc('login_users', {}, { auth: false }); } catch (e) { return fail(e); }
  $root.innerHTML = `
    <div class="auth-wrap"><div class="auth card stack" id="login">
      <div class="brand"><div class="brand-logo">🧋</div><div>${esc(state.shopName)}</div></div>
      <div id="step"></div>
    </div></div>`;
  const step = document.getElementById('step');
  const showUsers = () => {
    step.innerHTML = `<h2 style="text-align:center;margin-bottom:12px">Siapa yang bertugas?</h2>
      <div class="user-list">${users.map((u) => `<button class="user-btn" data-id="${u.id}"><div class="avatar">${esc(initials(u.name))}</div><div><strong>${esc(u.name)}</strong></div><div class="small muted">${u.role === 'owner' ? 'Pemilik' : 'Kasir'}</div></button>`).join('')}</div>`;
    step.querySelectorAll('.user-btn').forEach((b) => b.addEventListener('click', () => showPin(users.find((u) => u.id === Number(b.dataset.id)))));
  };
  const showPin = (u) => {
    let pin = '';
    step.innerHTML = `<div style="text-align:center"><div class="avatar" style="margin:0 auto 8px">${esc(initials(u.name))}</div>
      <strong>${esc(u.name)}</strong><div class="small muted">Masukkan PIN</div></div>
      <div class="pin-dots">${'<span></span>'.repeat(6)}</div>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-k="${n}">${n}</button>`).join('')}
        <button data-k="back" aria-label="Hapus">⌫</button><button data-k="0">0</button><button data-k="ok" style="background:var(--accent);color:var(--accent-ink)">OK</button></div>
      <button class="btn block" style="margin-top:12px" id="back">← Ganti pengguna</button>`;
    const dots = step.querySelectorAll('.pin-dots span');
    const paint = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
    const submit = async () => {
      if (pin.length < 4) return toast('PIN minimal 4 angka', true);
      try {
        const r = await rpc('login', { p_user_id: u.id, p_pin: pin }, { auth: false });
        if (!r.ok) throw new Error(r.error);
        saveLS(STORE.token, r.token);
        applyMe(await rpc('me'));
        state.cart.clear();
        location.hash = '#/' + (r.user.role === 'owner' ? 'dashboard' : 'kasir');
        render();
        flushQueue();
      } catch (e) { pin = ''; paint(); fail(e); }
    };
    const press = (k) => {
      if (k === 'back') pin = pin.slice(0, -1);
      else if (k === 'ok') return submit();
      else if (pin.length < 6) pin += k;
      paint();
    };
    step.querySelectorAll('.pinpad button').forEach((b) => b.addEventListener('click', () => press(b.dataset.k)));
    step.querySelector('#back').addEventListener('click', () => { document.removeEventListener('keydown', onKey); showUsers(); });
    const onKey = (e) => {
      if (!document.body.contains(step)) return document.removeEventListener('keydown', onKey);
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') press('back');
      else if (e.key === 'Enter') press('ok');
    };
    document.addEventListener('keydown', onKey);
  };
  if (!users.length) step.innerHTML = '<div class="empty">Belum ada pengguna aktif.</div>';
  else showUsers();
}

// ---------- KASIR (POS) ----------
async function pageKasir(view) {
  try {
    state.products = await rpc('products', { p_all: false });
    saveLS(STORE.products, state.products);
  } catch (e) {
    if (!(e instanceof OfflineError)) throw e;
    state.products = loadLS(STORE.products, []); // menu terakhir yang tersimpan di HP ini
  }
  const cats = ['Semua', ...new Set(state.products.map((p) => p.category))];
  if (!cats.includes(state.category)) state.category = 'Semua';

  view.innerHTML = `
    <div class="pos">
      <section class="stack">
        <div class="page-head" style="margin:0"><h1>Kasir</h1><span class="muted small" id="shiftInfo"></span></div>
        <div class="chips" id="cats"></div>
        <div class="products" id="products"></div>
      </section>
      <aside class="card cart" id="cart"></aside>
    </div>
    <button class="mobile-cartbar hidden" id="cartbar"></button>`;

  const shiftInfo = view.querySelector('#shiftInfo');
  const refreshShift = () => rpc('shift').then((s) => {
    shiftInfo.textContent = `Hari ini: ${s.today.trx_count} transaksi · ${rp(s.today.total_sales)}`;
  }).catch(() => { shiftInfo.textContent = state.offline ? '📴 Offline' : ''; });
  refreshShift();

  const catsEl = view.querySelector('#cats');
  const prodEl = view.querySelector('#products');
  const cartEl = view.querySelector('#cart');
  const barEl = view.querySelector('#cartbar');
  const byId = new Map(state.products.map((p) => [p.id, p]));
  for (const id of state.cart.keys()) if (!byId.has(id)) state.cart.delete(id);

  const total = () => [...state.cart].reduce((s, [id, q]) => s + byId.get(id).price * q, 0);
  const count = () => [...state.cart.values()].reduce((s, q) => s + q, 0);

  function drawCats() {
    catsEl.innerHTML = cats.map((c) => `<button class="chip ${c === state.category ? 'active' : ''}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
    catsEl.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => { state.category = b.dataset.c; drawCats(); drawProducts(); }));
  }
  function drawProducts() {
    const list = state.products.filter((p) => state.category === 'Semua' || p.category === state.category);
    prodEl.innerHTML = list.length ? list.map((p) => {
      const q = state.cart.get(p.id);
      return `<button class="product" data-id="${p.id}">${q ? `<span class="badge">${q}</span>` : ''}
        <span class="pname">${esc(p.name)}</span><span class="pprice">${rp(p.price)}</span></button>`;
    }).join('') : `<div class="empty" style="grid-column:1/-1">Belum ada menu. ${state.user.role === 'owner' ? 'Tambahkan di halaman <a href="#/menu">Menu</a>.' : 'Minta pemilik menambahkan menu.'}</div>`;
    prodEl.querySelectorAll('.product').forEach((b) => b.addEventListener('click', () => {
      const id = Number(b.dataset.id);
      state.cart.set(id, (state.cart.get(id) || 0) + 1);
      drawProducts(); drawCart();
    }));
  }
  function drawCart() {
    const t = total();
    const n = count();
    barEl.classList.toggle('hidden', n === 0 || state.cartOpen);
    barEl.innerHTML = `<span>🛒 ${n} item</span><span>${rp(t)} ›</span>`;
    const cashNum = Number(String(state.cash).replace(/\D/g, '')) || 0;
    const change = cashNum - t;
    const quick = [...new Set([t, ...[5000, 10000, 20000, 50000, 100000].filter((v) => v > t), Math.ceil(t / 10000) * 10000].filter((v) => v >= t && v > 0))].sort((a, b) => a - b).slice(0, 6);
    cartEl.classList.toggle('open', state.cartOpen);
    cartEl.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:12px"><h2>Pesanan</h2>
        <div class="row">${n ? '<button class="btn sm" id="clear">Kosongkan</button>' : ''}<button class="btn sm mobile-only" id="closeCart" style="${state.cartOpen ? '' : 'display:none'}">Tutup</button></div></div>
      ${n ? `<div class="cart-lines">${[...state.cart].map(([id, q]) => {
        const p = byId.get(id);
        return `<div class="cart-line"><div><div style="font-weight:600">${esc(p.name)}</div><div class="small muted">${rp(p.price)} × ${q} = <strong>${rp(p.price * q)}</strong></div></div>
          <div class="qty"><button data-dec="${id}" aria-label="Kurangi">−</button><span>${q}</span><button data-inc="${id}" aria-label="Tambah">+</button></div></div>`;
      }).join('')}</div>
      <div class="total-row"><span>Total</span><span class="big num">${rp(t)}</span></div>
      <div class="stack" style="gap:10px">
        <div class="pay-methods">${Object.entries(PAY_LABEL).map(([k, v]) => `<button class="chip ${state.payMethod === k ? 'active' : ''}" data-pay="${k}">${v}</button>`).join('')}</div>
        ${state.payMethod === 'tunai' ? `
          <label class="field">Uang diterima<input type="tel" inputmode="numeric" id="cash" placeholder="${esc(rp(t))} (uang pas)" value="${cashNum ? cashNum.toLocaleString('id-ID') : ''}"></label>
          <div class="quick-cash">${quick.map((v) => `<button class="btn sm" data-cash="${v}">${v === t ? 'Uang pas' : rpShort(v).replace(' rb', 'rb')}</button>`).join('')}</div>
          <div class="change ${cashNum && change < 0 ? 'bad' : ''}" id="change"><span>Kembalian</span><span class="num">${cashNum ? (change < 0 ? 'Kurang ' + rp(-change) : rp(change)) : rp(0)}</span></div>` : `<div class="alert ok small">Pastikan pembayaran ${PAY_LABEL[state.payMethod]} sudah masuk sebelum menyimpan.</div>`}
        <button class="btn primary lg block" id="pay">✔ Bayar & Simpan</button>
      </div>` : '<div class="empty">Ketuk menu untuk menambahkan pesanan.</div>'}`;

    cartEl.querySelectorAll('[data-inc]').forEach((b) => b.addEventListener('click', () => { const id = Number(b.dataset.inc); state.cart.set(id, state.cart.get(id) + 1); drawProducts(); drawCart(); }));
    cartEl.querySelectorAll('[data-dec]').forEach((b) => b.addEventListener('click', () => {
      const id = Number(b.dataset.dec); const q = state.cart.get(id) - 1;
      if (q <= 0) state.cart.delete(id); else state.cart.set(id, q);
      if (!state.cart.size) state.cartOpen = false;
      drawProducts(); drawCart();
    }));
    cartEl.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', () => { state.payMethod = b.dataset.pay; drawCart(); }));
    cartEl.querySelectorAll('[data-cash]').forEach((b) => b.addEventListener('click', () => { state.cash = b.dataset.cash; drawCart(); }));
    const cashIn = cartEl.querySelector('#cash');
    if (cashIn) cashIn.addEventListener('input', () => {
      const v = Number(cashIn.value.replace(/\D/g, '')) || 0;
      state.cash = v ? String(v) : '';
      const ch = cartEl.querySelector('#change');
      const c = v - t;
      ch.classList.toggle('bad', v > 0 && c < 0);
      ch.querySelector('.num').textContent = v ? (c < 0 ? 'Kurang ' + rp(-c) : rp(c)) : rp(0);
    });
    cartEl.querySelector('#clear')?.addEventListener('click', () => { state.cart.clear(); state.cash = ''; state.cartOpen = false; drawProducts(); drawCart(); });
    cartEl.querySelector('#closeCart')?.addEventListener('click', () => { state.cartOpen = false; drawCart(); });
    cartEl.querySelector('#pay')?.addEventListener('click', pay);
    let bd = document.querySelector('.backdrop');
    if (state.cartOpen && !bd && window.matchMedia('(max-width: 820px)').matches) {
      bd = document.createElement('div'); bd.className = 'backdrop';
      bd.addEventListener('click', () => { state.cartOpen = false; drawCart(); });
      document.body.appendChild(bd);
    } else if (!state.cartOpen && bd) bd.remove();
  }
  async function pay(e) {
    const btn = e.currentTarget;
    const t = total();
    const cashNum = Number(String(state.cash).replace(/\D/g, '')) || 0;
    if (state.payMethod === 'tunai' && cashNum && cashNum < t) return toast('Uang diterima kurang', true);
    btn.disabled = true;
    const order = {
      client_id: uuid(), client_time: new Date().toISOString(), user_id: state.user.id,
      items: [...state.cart].map(([productId, qty]) => ({ productId, qty })),
      payment_method: state.payMethod,
      cash_received: state.payMethod === 'tunai' ? (cashNum || t) : null,
    };
    const done = (trx) => {
      state.cart.clear(); state.cash = ''; state.cartOpen = false; state.payMethod = 'tunai';
      document.querySelector('.backdrop')?.remove();
      drawProducts(); drawCart(); refreshShift();
      showReceipt(trx, true);
    };
    try {
      done(await rpc('create_transaction', {
        p_items: order.items, p_payment_method: order.payment_method, p_cash_received: order.cash_received,
        p_note: null, p_client_id: order.client_id, p_client_time: null,
      }));
      if (myQueue().length) flushQueue();
    } catch (err) {
      if (!(err instanceof OfflineError)) { fail(err); btn.disabled = false; return; }
      // internet putus: simpan di HP, dikirim otomatis nanti
      saveLS(STORE.queue, [...queue(), order]);
      state.offline = true;
      updateOfflineBar();
      done(offlineTrx(order));
    }
  }
  barEl.addEventListener('click', () => { state.cartOpen = true; drawCart(); });
  drawCats(); drawProducts(); drawCart();
}

// bentuk transaksi dari antrean offline agar bisa ditampilkan seperti transaksi biasa
function offlineTrx(q) {
  const byId = new Map(loadLS(STORE.products, []).map((p) => [p.id, p]));
  const items = q.items.map((i) => { const p = byId.get(i.productId) || { name: 'Menu #' + i.productId, price: 0 }; return { name: p.name, price: p.price, qty: i.qty, subtotal: p.price * i.qty }; });
  const total = items.reduce((s, i) => s + i.subtotal, 0);
  const d = new Date(q.client_time);
  let date = q.client_time.slice(0, 10); let time = q.client_time.slice(11, 19);
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: state.timezone || 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]));
    date = `${parts.year}-${parts.month}-${parts.day}`; time = `${parts.hour}:${parts.minute}:${parts.second}`;
  } catch { /* pakai UTC */ }
  return { id: q.client_id, offline: true, error: q.error, code: 'Belum terkirim', local_date: date, local_time: time, kasir: state.user?.name || '', items, total,
    item_count: q.items.reduce((s, i) => s + i.qty, 0), payment_method: q.payment_method, cash_received: q.cash_received ?? total, status: 'paid' };
}

function receiptHtml(t) {
  const change = t.payment_method === 'tunai' ? t.cash_received - t.total : 0;
  return `<div class="receipt">
    <div style="text-align:center;font-weight:700">${esc(state.shopName)}</div>
    <div style="text-align:center" class="small">${esc(t.code)}<br>${fmtDate(t.local_date)} ${esc(t.local_time.slice(0, 5))} · ${esc(t.kasir)}</div>
    <hr style="border:0;border-top:1px dashed var(--border)">
    ${t.items.map((i) => `<div class="line"><span>${i.qty}× ${esc(i.name)}</span><span>${rp(i.subtotal)}</span></div>`).join('')}
    <hr style="border:0;border-top:1px dashed var(--border)">
    <div class="line"><strong>TOTAL</strong><strong>${rp(t.total)}</strong></div>
    <div class="line"><span>${PAY_LABEL[t.payment_method]}</span><span>${rp(t.payment_method === 'tunai' ? t.cash_received : t.total)}</span></div>
    ${t.payment_method === 'tunai' ? `<div class="line"><span>Kembali</span><span>${rp(change)}</span></div>` : ''}
    ${t.status === 'void' ? `<div style="text-align:center;color:var(--danger);font-weight:700;margin-top:6px">DIBATALKAN: ${esc(t.void_reason)}</div>` : ''}
  </div>`;
}

function showReceipt(t, fresh = false) {
  const change = t.payment_method === 'tunai' ? t.cash_received - t.total : 0;
  modal(`${fresh ? `<div class="alert ok" style="text-align:center;margin-bottom:12px">✔ Transaksi tersimpan${t.offline ? ' di HP (offline) — akan dikirim otomatis saat internet kembali' : ''}${t.payment_method === 'tunai' ? `<div style="font-size:1.6rem;margin-top:4px">Kembalian ${rp(change)}</div>` : ''}</div>` : '<h2>Detail transaksi</h2>'}
    ${receiptHtml(t)}
    <div class="actions"><button class="btn" onclick="window.print()">Cetak</button><button class="btn primary" data-close>${fresh ? 'Transaksi baru' : 'Tutup'}</button></div>`);
}

function trxCard(t, { canVoid }) {
  return `<div class="trx ${t.status === 'void' ? 'void' : ''}">
    <div class="trx-head"><div><strong>${esc(t.local_time.slice(0, 5))}</strong> <span class="small muted">${esc(t.code)}</span></div>
      <strong class="num">${rp(t.total)}</strong></div>
    <div class="small">${t.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</div>
    <div class="row small" style="justify-content:space-between">
      <div class="row"><span class="pill">${PAY_LABEL[t.payment_method]}</span>
      ${t.status === 'void' ? `<span class="pill bad">Batal: ${esc(t.void_reason)}</span>` : (t.closing_id ? '<span class="pill ok">Sudah tutup kasir</span>' : '')}</div>
      <div class="row"><button class="btn sm" data-detail="${t.id}">Detail</button>
      ${canVoid && t.status === 'paid' ? `<button class="btn sm danger" data-void="${t.id}">Batalkan</button>` : ''}</div>
    </div></div>`;
}

function bindTrxActions(el, list, reload) {
  el.querySelectorAll('[data-detail]').forEach((b) => b.addEventListener('click', () => showReceipt(list.find((t) => t.id === Number(b.dataset.detail)))));
  el.querySelectorAll('[data-void]').forEach((b) => b.addEventListener('click', async () => {
    const t = list.find((x) => x.id === Number(b.dataset.void));
    const reason = await promptModal({ title: `Batalkan ${t.code}?`, label: 'Alasan pembatalan (wajib, akan dilihat pemilik)', placeholder: 'mis. salah input menu', okText: 'Batalkan transaksi', danger: true });
    if (!reason) return;
    try { await rpc('void_transaction', { p_id: t.id, p_reason: reason }); toast('Transaksi dibatalkan'); reload(); } catch (e) { fail(e); }
  }));
}

async function pageRiwayat(view) {
  const load = async () => {
    const pending = myQueue().map(offlineTrx);
    let list = [];
    try { list = await rpc('transactions'); } catch (e) { if (!(e instanceof OfflineError) || !pending.length) throw e; }
    const paid = [...pending, ...list].filter((t) => t.status === 'paid' && !t.error);
    view.innerHTML = `<div class="page-head"><h1>Riwayat hari ini</h1><span class="muted">${fmtDateDay(state.today)}</span></div>
      ${pending.length ? `<div class="card stack" style="margin-bottom:16px"><h2>⏳ Belum terkirim (${pending.length})</h2>
        <p class="small muted" style="margin:0">Tersimpan di HP ini saat offline. Akan dikirim otomatis begitu ada internet. Jangan hapus data browser / cache dulu.</p>
        ${pending.map((t) => `<div class="trx"><div class="trx-head"><div><strong>${esc(t.local_time.slice(0, 5))}</strong> <span class="small muted">${fmtDate(t.local_date)}</span></div><strong class="num">${rp(t.total)}</strong></div>
          <div class="small">${t.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}</div>
          ${t.error ? `<div class="row small" style="justify-content:space-between"><span class="pill bad">Ditolak: ${esc(t.error)}</span><button class="btn sm danger" data-drop="${esc(t.id)}">Hapus</button></div>` : ''}</div>`).join('')}
        <button class="btn" id="sync">Kirim sekarang</button></div>` : ''}
      <div class="grid grid-3" style="margin-bottom:16px">
        <div class="card stat"><div class="label">Transaksi</div><div class="value">${paid.length}</div></div>
        <div class="card stat"><div class="label">Total penjualan</div><div class="value">${rp(paid.reduce((s, t) => s + t.total, 0))}</div></div>
        <div class="card stat"><div class="label">Item terjual</div><div class="value">${paid.reduce((s, t) => s + t.item_count, 0)}</div></div>
      </div>
      <div class="stack" id="list">${list.length ? list.map((t) => trxCard(t, { canVoid: !t.closing_id })).join('') : '<div class="empty card">Belum ada transaksi hari ini.</div>'}</div>`;
    bindTrxActions(view, list, load);
    view.querySelector('#sync')?.addEventListener('click', async () => {
      const n = await flushQueue();
      if (!n) toast(navigator.onLine ? 'Belum ada yang terkirim' : 'Masih offline', true);
      load().catch(fail);
    });
    view.querySelectorAll('[data-drop]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await promptModal({ title: 'Hapus transaksi yang ditolak?', label: 'Ketik HAPUS untuk konfirmasi', okText: 'Hapus', danger: true });
      if ((ok || '').toUpperCase() !== 'HAPUS') return;
      saveLS(STORE.queue, queue().filter((x) => x.client_id !== b.dataset.drop));
      updateOfflineBar(); load().catch(fail);
    }));
  };
  await load();
}

async function pageTutup(view) {
  const load = async () => {
    if (myQueue().length) await flushQueue();
    const waiting = myQueue().length;
    let s;
    try { s = await rpc('shift'); } catch (e) {
      if (!(e instanceof OfflineError)) throw e;
      view.innerHTML = `<div class="page-head"><h1>Tutup Kasir</h1></div><div class="alert bad">📴 Tutup kasir butuh internet${waiting ? `. Masih ada ${waiting} transaksi tersimpan di HP yang akan dikirim lebih dulu` : ''}. Penjualan tetap bisa dicatat di halaman <a href="#/kasir">Kasir</a>.</div>`;
      return;
    }
    const o = s.open;
    view.innerHTML = `<div class="page-head"><h1>Tutup Kasir</h1><span class="muted">${fmtDateDay(state.today)}</span></div>
      <div class="grid grid-2">
        <div class="card stack">
          <h2>Belum disetor</h2>
          ${waiting ? `<div class="alert bad">Masih ada ${waiting} transaksi offline yang belum terkirim. Sambungkan internet dan buka <a href="#/riwayat">Riwayat</a> sebelum tutup kasir.</div>` : o.trx_count || o.expense_count ? `
            <table><tbody>
              <tr><td>Jumlah transaksi</td><td class="r">${o.trx_count}</td></tr>
              <tr><td>Item terjual</td><td class="r">${o.cups}</td></tr>
              <tr><td>QRIS</td><td class="r">${rp(o.qris)}</td></tr>
              <tr><td>Transfer</td><td class="r">${rp(o.transfer)}</td></tr>
              <tr><td><strong>Total penjualan</strong></td><td class="r"><strong>${rp(o.total_sales)}</strong></td></tr>
            </tbody></table>
            <div>
              <h3 style="margin-bottom:4px">Uang tunai di laci</h3>
              <table><tbody>
                <tr><td>Penjualan tunai</td><td class="r">${rp(o.cash_sales)}</td></tr>
                <tr><td>Dikurangi pengeluaran dari laci <span class="muted small">(${o.expense_count}×, <a href="#/pengeluaran">lihat</a>)</span></td><td class="r">−${rp(o.expense_cash)}</td></tr>
                <tr><td><strong>Seharusnya ada di laci</strong></td><td class="r"><strong>${rp(o.cash)}</strong></td></tr>
              </tbody></table>
            </div>
            <form class="stack" id="f">
              <label class="field">Hitung uang tunai penjualan di laci (tanpa modal awal)
                <input type="tel" inputmode="numeric" name="actual" required placeholder="${esc(rp(o.cash))}"></label>
              <div class="change" id="diff"><span>Selisih</span><span class="num">–</span></div>
              <label class="field">Catatan (opsional)<input type="text" name="note" maxlength="200" placeholder="mis. uang dititipkan ke Bu Ani"></label>
              <button class="btn primary lg block">Tutup kasir & kirim laporan</button>
            </form>` : '<div class="empty">Semua transaksi sudah ditutup. 👍</div>'}
        </div>
        <div class="card stack">
          <h2>Laporan tutup kasir hari ini</h2>
          ${s.closings.length ? s.closings.map((c) => `<div class="trx">
            <div class="trx-head"><strong>${esc(c.local_time.slice(0, 5))}</strong><strong>${rp(c.total_sales)}</strong></div>
            <div class="small">${c.trx_count} transaksi${c.expense_cash ? ` · pengeluaran laci ${rp(c.expense_cash)}` : ''} · tunai seharusnya ${rp(c.expected_cash)}, dihitung ${rp(c.actual_cash)}</div>
            <div>${diffPill(c.difference)}</div></div>`).join('') : '<div class="empty">Belum ada.</div>'}
        </div>
      </div>`;
    const f = view.querySelector('#f');
    if (!f) return;
    const inp = f.querySelector('[name=actual]');
    inp.addEventListener('input', () => {
      const v = Number(inp.value.replace(/\D/g, ''));
      inp.value = inp.value.replace(/\D/g, '') ? v.toLocaleString('id-ID') : '';
      const d = view.querySelector('#diff');
      if (!inp.value) { d.className = 'change'; d.querySelector('.num').textContent = '–'; return; }
      const diff = v - o.cash;
      d.className = 'change' + (diff < 0 ? ' bad' : '');
      d.querySelector('.num').textContent = diff === 0 ? 'Pas ✔' : (diff < 0 ? 'Kurang ' : 'Lebih ') + rp(Math.abs(diff));
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const actualCash = Number(inp.value.replace(/\D/g, ''));
      try {
        await rpc('close_shift', { p_actual_cash: actualCash, p_note: f.querySelector('[name=note]').value });
        toast('Laporan tutup kasir terkirim ke pemilik');
        load();
      } catch (err) { fail(err); }
    });
  };
  await load();
}
const diffPill = (d) => d === 0 ? '<span class="pill ok">Uang pas</span>' : d < 0 ? `<span class="pill bad">Kurang ${rp(-d)}</span>` : `<span class="pill warn">Lebih ${rp(d)}</span>`;

// ---------- charts ----------
// keys: [{ key: 'total', name: 'Pemasukan', cls: 's1' }, ...] — beberapa batang berdampingan per periode
const CHART_KEYS = [{ key: 'total', name: 'Penjualan', cls: 's1' }, { key: 'cost', name: 'HPP + biaya', cls: 's2' }];
function barChart(container, series, { labelOf, tipOf, height = 220, keys = CHART_KEYS }) {
  const W = Math.max(280, container.clientWidth || 600);
  const H = height;
  const pad = { l: 46, r: 8, t: 12, b: 26 };
  const n = series.length;
  const max = Math.max(1, ...series.flatMap((s) => keys.map((k) => s[k.key] || 0)));
  // 4 garis bantu dengan angka bulat (mis. 0, 10rb, 20rb, 30rb, 40rb)
  const step = (() => { const raw = max / 4; const p = 10 ** Math.floor(Math.log10(raw)); const m = raw / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; })();
  const niceMax = step * 4;
  const iw = W - pad.l - pad.r; const ih = H - pad.t - pad.b;
  const slot = iw / n;
  const gap = 2; // celah 2px antar batang dalam satu kelompok
  const groupW = Math.max(2 * keys.length, Math.min(28 * keys.length, slot * 0.8));
  const bw = Math.max(1.5, (groupW - gap * (keys.length - 1)) / keys.length);
  const y = (v) => pad.t + ih - (v / niceMax) * ih;
  const ticks = [0, .25, .5, .75, 1].map((f) => f * niceMax);
  const labelEvery = Math.ceil(n / Math.floor(iw / 44));
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafik ${keys.map((k) => k.name).join(' dan ')}">`;
  for (const t of ticks) svg += `<line class="gridline" x1="${pad.l}" x2="${W - pad.r}" y1="${y(t)}" y2="${y(t)}"/><text class="axis" x="${pad.l - 6}" y="${y(t) + 4}" text-anchor="end">${rpShort(t)}</text>`;
  series.forEach((s, i) => {
    const x0 = pad.l + i * slot + (slot - groupW) / 2;
    keys.forEach((k, j) => {
      const x = x0 + j * (bw + gap);
      const h = Math.max(0, pad.t + ih - y(s[k.key] || 0));
      if (h <= 0) return;
      const r = Math.min(4, bw / 2, h);
      svg += `<path class="bar ${k.cls}" data-i="${i}" d="M${x},${pad.t + ih} V${pad.t + ih - h + r} Q${x},${pad.t + ih - h} ${x + r},${pad.t + ih - h} H${x + bw - r} Q${x + bw},${pad.t + ih - h} ${x + bw},${pad.t + ih - h + r} V${pad.t + ih} Z"/>`;
    });
    if (i % labelEvery === 0) svg += `<text class="axis" x="${pad.l + i * slot + slot / 2}" y="${H - 8}" text-anchor="middle">${esc(labelOf(s))}</text>`;
    svg += `<rect class="hit" data-i="${i}" x="${pad.l + i * slot}" y="${pad.t}" width="${slot}" height="${ih}"/>`;
  });
  svg += '</svg>';
  const legend = keys.length > 1
    ? `<div class="legend">${keys.map((k) => `<span><i class="swatch ${k.cls}"></i>${esc(k.name)}</span>`).join('')}</div>` : '';
  container.classList.add('chart');
  container.innerHTML = legend + '<div class="plot">' + svg + '<div class="tooltip hidden"></div></div>';
  container = container.querySelector('.plot');
  const tip = container.querySelector('.tooltip');
  const bars = container.querySelectorAll('.bar');
  container.querySelectorAll('.hit').forEach((h) => {
    const show = () => {
      const i = Number(h.dataset.i); const s = series[i];
      const rect = container.getBoundingClientRect(); const scale = rect.width / W;
      tip.innerHTML = tipOf(s);
      tip.classList.remove('hidden'); // harus terlihat dulu agar lebarnya bisa diukur
      const cx = (pad.l + i * slot + slot / 2) * scale;
      tip.style.left = `${cx}px`;
      // jaga tooltip tetap di dalam kartu saat di dekat tepi kiri/kanan
      const half = tip.offsetWidth / 2;
      const shift = cx + half > rect.width ? '-100%' : cx - half < 0 ? '0%' : '-50%';
      tip.style.transform = `translate(${shift}, -110%)`;
      tip.style.top = `${y(Math.max(...keys.map((k) => s[k.key] || 0))) * scale}px`;
      tip.classList.remove('hidden');
      bars.forEach((b) => b.classList.toggle('dim', Number(b.dataset.i) !== i));
    };
    h.addEventListener('mouseenter', show);
    h.addEventListener('click', show);
  });
  container.addEventListener('mouseleave', () => { tip.classList.add('hidden'); bars.forEach((b) => b.classList.remove('dim')); });
}

function hbars(rows, { val = (r) => r.total, fmt = rp, sub = () => '', cls = '' } = {}) {
  if (!rows.length) return '<div class="empty">Belum ada data.</div>';
  const max = Math.max(...rows.map(val), 1);
  return `<div class="hbars">${rows.map((r) => `<div class="hbar"><div class="top"><span>${esc(r.name)} <span class="muted small">${sub(r)}</span></span><strong class="num">${fmt(val(r))}</strong></div>
    <div class="track"><div class="fill ${cls}" style="width:${(val(r) / max) * 100}%"></div></div></div>`).join('')}</div>`;
}

// ---------- OWNER: dashboard ----------
async function pageDashboard(view) {
  const s = await rpc('summary');
  const y = state.today.slice(0, 4); const m = Number(state.today.slice(5, 7));
  view.innerHTML = `
    <div class="page-head"><div><h1>Dashboard</h1><div class="muted small">${fmtDateDay(state.today)} ${y}</div></div>
      <a class="btn" href="#/laporan">Lihat laporan lengkap →</a></div>
    <div class="grid grid-3">
      <div class="card stat"><div class="label">Pemasukan hari ini</div><div class="value">${rp(s.today.total)}</div>
        <div class="sub">${s.today.trx_count} transaksi · ${s.today.cups} item</div><div class="sub">${pctDelta(s.today.total, s.yesterday.total)} vs kemarin (${rp(s.yesterday.total)})</div>${profitSplit(s.today)}</div>
      <div class="card stat"><div class="label">Pemasukan ${BULAN_PANJANG[m - 1]}</div><div class="value">${rp(s.month.total)}</div>
        <div class="sub">${s.month.trx_count} transaksi · ${s.month.cups} item</div><div class="sub">${pctDelta(s.month.total, s.lastMonth.total)} vs bulan lalu (${rp(s.lastMonth.total)})</div>${profitSplit(s.month)}</div>
      <div class="card stat"><div class="label">Pemasukan tahun ${y}</div><div class="value">${rp(s.year.total)}</div>
        <div class="sub">${s.year.trx_count} transaksi · ${s.year.cups} item</div><div class="sub">Tahun lalu: ${rp(s.lastYear.total)}</div>${profitSplit(s.year)}</div>
    </div>
    ${s.voidToday.c ? `<div class="alert" style="margin-top:12px">⚠ Ada ${s.voidToday.c} transaksi dibatalkan hari ini (${rp(s.voidToday.total)}). <a href="#/transaksi">Periksa alasannya</a>.</div>` : ''}
    <div class="grid grid-2" style="margin-top:12px">
      <div class="card"><h2>7 hari terakhir</h2><div id="c7"></div>${seriesTable(s.last7, fmtDateDay, 'Tanggal')}</div>
      <div class="card"><h2>Kasir hari ini</h2>
        ${s.kasirToday.length ? `<div class="table-wrap"><table><thead><tr><th>Kasir</th><th class="r">Trx</th><th class="r">Total</th><th class="r">Jam</th></tr></thead><tbody>
          ${s.kasirToday.map((k) => `<tr><td>${esc(k.name)}</td><td class="r">${k.trx_count}</td><td class="r">${rp(k.total)}</td><td class="r">${esc(k.last_time.slice(0, 5))}</td></tr>`).join('')}</tbody></table></div>`
        : '<div class="empty">Belum ada penjualan hari ini.</div>'}
      </div>
    </div>`;
  barChart(view.querySelector('#c7'), s.last7, {
    labelOf: (d) => HARI[new Date(d.key + 'T00:00:00Z').getUTCDay()],
    tipOf: (d) => tipHtml(fmtDateDay(d.key), d),
  });
}

const signedRp = (n) => (n < 0 ? '−' : '') + rp(Math.abs(n));
const pctText = (n, d) => (d ? `${String(Math.round((n / d) * 100)).replace('-', '−')}%` : '–');
function profitSplit(x) {
  return `<div class="stat-split"><span class="k">HPP + biaya</span><span class="v">${rp(x.cost)}</span>
    <span class="k">Laba bersih</span><span class="v ${x.profit < 0 ? 'delta-down' : 'delta-up'}">${signedRp(x.profit)}</span></div>
    ${x.hpp_missing ? `<div class="sub">⚠ ${x.hpp_missing} item belum ada HPP · <a href="#/bahan">isi</a></div>` : ''}`;
}
function tipHtml(title, x) {
  return `${esc(title)}<div class="tip-row"><span><i class="swatch"></i> Penjualan</span><strong>${rp(x.total)}</strong></div>
    <div class="tip-row"><span><i class="swatch s2"></i> HPP + biaya</span><strong>${rp(x.cost)}</strong></div>
    <div class="tip-row"><span>Laba bersih</span><strong>${signedRp(x.profit)}</strong></div>`;
}
function seriesTable(rows, label, keyName, totals) {
  const tr = (x, b) => { const w = (v) => (b ? `<strong>${v}</strong>` : v); return `<td class="r">${w(x.trx_count)}</td><td class="r">${w(rp(x.total))}</td><td class="r">${w(rp(x.hpp))}</td><td class="r">${w(rp(x.opex))}</td><td class="r">${w(signedRp(x.profit))}</td>`; };
  return `<details style="margin-top:8px"><summary class="small muted" style="cursor:pointer">Tampilkan tabel</summary>
    <div class="table-wrap"><table><thead><tr><th>${keyName}</th><th class="r">Trx</th><th class="r">Penjualan</th><th class="r">HPP</th><th class="r">Biaya</th><th class="r">Laba</th></tr></thead><tbody>
    ${rows.map((x) => `<tr><td>${label(x.key)}</td>${tr(x)}</tr>`).join('')}
    ${totals ? `<tr><td><strong>Total</strong></td>${tr(totals, true)}</tr>` : ''}
    </tbody></table></div></details>`;
}

// ---------- laba rugi & arus kas ----------
function groupLedger(ledger, kind) {
  const m = new Map();
  for (const l of ledger.filter((x) => x.kind === kind)) m.set(l.name, (m.get(l.name) || 0) + l.total);
  return [...m].map(([name, total]) => ({ name, total })).sort((a, b) => b.total - a.total);
}
const kindTotal = (ledger, kind) => ledger.filter((x) => x.kind === kind).reduce((s, x) => s + x.total, 0);
// baris laporan: [label, jumlah, gaya] — gaya: 'h' judul, 'sub' rincian, 'total' subtotal, 'grand' hasil akhir
function plRows(r) {
  const s = r.summary;
  const rows = [['Penjualan', s.total, 'total'], ['HPP (modal bahan yang terjual)', -s.hpp, ''], ['Laba kotor', s.gross, 'total'], ['Biaya operasional', null, 'h']];
  const opex = groupLedger(r.ledger, 'operasional');
  for (const o of opex) rows.push([o.name, -o.total, 'sub']);
  if (!opex.length) rows.push(['(belum ada)', 0, 'sub']);
  rows.push(['Total biaya operasional', -s.opex, 'total']);
  const other = groupLedger(r.ledger, 'pendapatan_lain');
  if (other.length) {
    rows.push(['Pendapatan lain', null, 'h']);
    for (const o of other) rows.push([o.name, o.total, 'sub']);
  }
  rows.push(['LABA BERSIH', s.profit, 'grand']);
  return rows;
}
function cashRows(r) {
  const pay = Object.fromEntries(r.payments.map((p) => [p.name, p.total]));
  const inRows = [['Penjualan tunai', pay.tunai || 0], ['Penjualan QRIS', pay.qris || 0], ['Penjualan transfer', pay.transfer || 0],
    ['Tambahan modal', kindTotal(r.ledger, 'modal')], ['Pendapatan lain', kindTotal(r.ledger, 'pendapatan_lain')]];
  const outRows = OUT_KINDS.map((k) => [KIND[k], kindTotal(r.ledger, k)]);
  const tin = inRows.reduce((a, x) => a + x[1], 0); const tout = outRows.reduce((a, x) => a + x[1], 0);
  const rows = [['Uang masuk', null, 'h'], ...inRows.filter((x) => x[1]).map((x) => [x[0], x[1], 'sub']), ['Total uang masuk', tin, 'total'],
    ['Uang keluar', null, 'h'], ...outRows.filter((x) => x[1]).map((x) => [x[0], -x[1], 'sub']), ['Total uang keluar', -tout, 'total'],
    ['SELISIH KAS (masuk − keluar)', tin - tout, 'grand']];
  return rows;
}
function statementTable(rows) {
  return `<table class="statement"><tbody>${rows.map(([label, v, st]) => `<tr class="${st}"><td>${esc(label)}</td><td class="r">${v === null ? '' : signedRp(v)}</td></tr>`).join('')}</tbody></table>`;
}
function exportStatement(r, from, to) {
  const rows = [[`Laporan laba rugi ${state.shopName}`, ''], ['Periode', `${from} s.d. ${to}`], ['', '']];
  for (const [label, v] of plRows(r)) rows.push([label, v === null ? '' : v]);
  rows.push(['', ''], ['Arus kas', '']);
  for (const [label, v] of cashRows(r)) rows.push([label, v === null ? '' : v]);
  if (r.summary.hpp_missing) rows.push(['', ''], [`Catatan: ${r.summary.hpp_missing} item terjual belum punya HPP`, '']);
  downloadCsv(`laba-rugi_${from}_sd_${to}.csv`, rows);
}

// ---------- OWNER: laporan ----------
const reportRange = { preset: 'month', from: null, to: null };
function presetRange(p, today) {
  const y = Number(today.slice(0, 4)); const m = Number(today.slice(5, 7));
  switch (p) {
    case 'today': return [today, today];
    case 'yesterday': return [addDays(today, -1), addDays(today, -1)];
    case '7d': return [addDays(today, -6), today];
    case '30d': return [addDays(today, -29), today];
    case 'month': return [`${today.slice(0, 7)}-01`, lastDayOfMonth(y, m)];
    case 'lastmonth': { const ly = m === 1 ? y - 1 : y; const lm = m === 1 ? 12 : m - 1; return [`${ly}-${String(lm).padStart(2, '0')}-01`, lastDayOfMonth(ly, lm)]; }
    case 'year': return [`${y}-01-01`, `${y}-12-31`];
    case 'lastyear': return [`${y - 1}-01-01`, `${y - 1}-12-31`];
    default: return [reportRange.from || today, reportRange.to || today];
  }
}
const PRESETS = [['today', 'Hari ini'], ['yesterday', 'Kemarin'], ['7d', '7 hari'], ['30d', '30 hari'], ['month', 'Bulan ini'], ['lastmonth', 'Bulan lalu'], ['year', 'Tahun ini'], ['lastyear', 'Tahun lalu'], ['custom', 'Pilih tanggal']];

async function pageLaporan(view) {
  const [from, to] = presetRange(reportRange.preset, state.today);
  reportRange.from = from; reportRange.to = to;
  const days = (Date.parse(to) - Date.parse(from)) / 864e5 + 1;
  const group = days > 62 ? 'month' : 'day';
  const r = await rpc('report', { p_from: from, p_to: to, p_group: group });
  const avgPerTrx = r.summary.trx_count ? r.summary.total / r.summary.trx_count : 0;
  const activeDays = r.series.filter((x) => x.total > 0).length;
  const best = r.series.reduce((a, b) => (b.total > (a?.total || 0) ? b : a), null);
  const label = group === 'month' ? fmtMonth : fmtDateDay;
  view.innerHTML = `
    <div class="page-head"><h1>Laporan Keuangan</h1>
      <div class="row"><button class="btn" id="csvPl">⬇ Laba rugi (CSV)</button><button class="btn" data-csv-sales data-from="${from}" data-to="${to}">⬇ Penjualan (CSV)</button>
      <button class="btn" data-csv-exp data-from="${from}" data-to="${to}">⬇ Kas (CSV)</button></div></div>
    <div class="card stack" style="margin-bottom:12px">
      <div class="chips">${PRESETS.map(([k, v]) => `<button class="chip ${reportRange.preset === k ? 'active' : ''}" data-p="${k}">${v}</button>`).join('')}</div>
      <form class="row" id="custom">
        <label class="field" style="flex:1;min-width:140px">Dari<input type="date" name="from" value="${from}"></label>
        <label class="field" style="flex:1;min-width:140px">Sampai<input type="date" name="to" value="${to}"></label>
        <button class="btn primary" style="align-self:flex-end">Terapkan</button>
      </form>
    </div>
    <div class="grid grid-3">
      <div class="card stat"><div class="label">Penjualan</div><div class="value">${rp(r.summary.total)}</div><div class="sub">${fmtDate(from)}${from !== to ? ' – ' + fmtDate(to) : ''}</div></div>
      <div class="card stat"><div class="label">Laba kotor (penjualan − HPP)</div><div class="value ${r.summary.gross < 0 ? 'neg' : ''}">${signedRp(r.summary.gross)}</div>
        <div class="sub">Margin ${pctText(r.summary.gross, r.summary.total)} · HPP ${rp(r.summary.hpp)}</div></div>
      <div class="card stat"><div class="label">Laba bersih</div><div class="value ${r.summary.profit < 0 ? 'neg' : ''}">${signedRp(r.summary.profit)}</div>
        <div class="sub">Margin ${pctText(r.summary.profit, r.summary.total)} · biaya operasional ${rp(r.summary.opex)}</div></div>
    </div>
    ${r.summary.hpp_missing ? `<div class="alert" style="margin-top:12px">⚠ ${r.summary.hpp_missing} item terjual di periode ini belum punya HPP, sehingga laba terlihat lebih besar dari sebenarnya. <a href="#/bahan">Isi HPP di Bahan & HPP</a>.</div>` : ''}
    <div class="grid grid-3" style="margin-top:12px">
      <div class="card stat"><div class="label">Transaksi · item</div><div class="value">${r.summary.trx_count.toLocaleString('id-ID')} · ${r.summary.cups.toLocaleString('id-ID')}</div><div class="sub">Rata-rata ${rp(avgPerTrx)} per transaksi</div></div>
      <div class="card stat"><div class="label">${group === 'month' ? 'Bulan' : 'Hari'} terbaik</div><div class="value">${best ? rp(best.total) : '–'}</div><div class="sub">${best ? label(best.key) : 'Belum ada penjualan'} · ${activeDays} ${group === 'month' ? 'bulan' : 'hari'} berjualan</div></div>
    </div>
    ${r.voids.trx_count || r.closing.shortage ? `<div class="alert" style="margin-top:12px">
      ${r.voids.trx_count ? `⚠ ${r.voids.trx_count} transaksi dibatalkan (${rp(r.voids.total)}). ` : ''}
      ${r.closing.shortage ? `⚠ Kekurangan uang saat tutup kasir: ${rp(-r.closing.shortage)}. ` : ''}<a href="#/transaksi">Lihat detail</a></div>` : ''}
    <div class="grid grid-2" style="margin-top:12px">
      <div class="card"><h2>Laba rugi</h2>${statementTable(plRows(r))}
        <p class="small muted">Belanja bahan periode ini: ${rp(kindTotal(r.ledger, 'bahan'))} (sebagai pembanding HPP ${rp(r.summary.hpp)}). Jika belanja jauh lebih besar dari HPP, bisa jadi stok bertambah, takaran resep kurang tepat, atau ada bahan terbuang.</p></div>
      <div class="card"><h2>Arus kas</h2>${statementTable(cashRows(r))}
        <p class="small muted">Arus kas menunjukkan uang yang benar-benar masuk dan keluar, termasuk beli peralatan, ambil uang pribadi, dan tambahan modal yang tidak masuk laba rugi.</p></div>
    </div>
    <div class="card" style="margin-top:12px"><h2>Penjualan & (HPP + biaya) per ${group === 'month' ? 'bulan' : 'hari'}</h2><div id="chart"></div>
      ${seriesTable(r.series, label, group === 'month' ? 'Bulan' : 'Tanggal', r.summary)}
    </div>
    <div class="card" style="margin-top:12px"><h2>Uang keluar per kategori</h2>${hbars(r.expenseCategories, { sub: (e) => `${e.count}×`, cls: 's2' })}</div>
    <div class="grid grid-2" style="margin-top:12px">
      <div class="stack" style="gap:12px">
        <div class="card"><h2>Menu terlaris</h2>${hbars(r.products.slice(0, 15), { sub: (p) => `${p.qty} terjual` })}</div>
        <div class="card"><h2>Menu paling menguntungkan</h2>
          ${hbars(r.products.filter((p) => p.known > 0).sort((a, b) => b.gross - a.gross).slice(0, 15), { val: (p) => p.gross, sub: (p) => `${p.qty} terjual · margin ${pctText(p.gross, p.known)}${p.missing ? ` · ${p.missing} tanpa HPP tidak dihitung` : ''}` })}
          <p class="small muted">Laba kotor per menu (penjualan − HPP), hanya dari penjualan yang sudah punya HPP.</p></div>
      </div>
      <div class="stack" style="gap:12px">
        <div class="card"><h2>Per kategori</h2>${hbars(r.categories, { sub: (p) => `${p.qty} item` })}</div>
        <div class="card"><h2>Per kasir</h2>${hbars(r.kasir, { sub: (p) => `${p.trx_count} trx` })}</div>
        <div class="card"><h2>Metode pembayaran</h2>${hbars(r.payments.map((p) => ({ ...p, name: PAY_LABEL[p.name] || p.name })), { sub: (p) => `${p.trx_count} trx` })}</div>
      </div>
    </div>
    <div class="card" style="margin-top:12px"><h2>Jam ramai</h2>${hbars(r.hours.map((h) => ({ ...h, name: `${String(h.hour).padStart(2, '0')}.00–${String(h.hour + 1).padStart(2, '0')}.00` })), { sub: (h) => `${h.trx_count} trx` })}</div>`;

  bindCsv(view, '[data-csv-sales]', exportSales);
  view.querySelector('#csvPl').addEventListener('click', () => exportStatement(r, from, to));
  bindCsv(view, '[data-csv-exp]', exportExpenses);
  barChart(view.querySelector('#chart'), r.series, {
    labelOf: (x) => group === 'month' ? BULAN[Number(x.key.slice(5, 7)) - 1] : String(Number(x.key.slice(8, 10))),
    tipOf: (x) => tipHtml(label(x.key), x),
  });
  view.querySelectorAll('[data-p]').forEach((b) => b.addEventListener('click', () => {
    reportRange.preset = b.dataset.p;
    if (b.dataset.p === 'custom') { view.querySelector('#custom [name=from]').focus(); return; }
    pageLaporan(view).catch(fail);
  }));
  view.querySelector('#custom').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    if (f.get('from') > f.get('to')) return toast('Tanggal awal harus sebelum tanggal akhir', true);
    reportRange.preset = 'custom'; reportRange.from = f.get('from'); reportRange.to = f.get('to');
    pageLaporan(view).catch(fail);
  });
}

// ---------- OWNER: transaksi & tutup kasir ----------
const trxFilter = { from: null, to: null, userId: '', status: '' };
async function pageTransaksi(view) {
  trxFilter.from ||= state.today; trxFilter.to ||= state.today;
  const [users, list, closings] = await Promise.all([
    rpc('users'),
    rpc('transactions', { p_from: trxFilter.from, p_to: trxFilter.to, p_user_id: trxFilter.userId ? Number(trxFilter.userId) : null, p_status: trxFilter.status || null }),
    rpc('closings', { p_from: trxFilter.from, p_to: trxFilter.to }),
  ]);
  const paid = list.filter((t) => t.status === 'paid');
  view.innerHTML = `
    <div class="page-head"><h1>Transaksi</h1></div>
    <form class="card row" id="f" style="margin-bottom:12px;align-items:flex-end">
      <label class="field" style="flex:1;min-width:130px">Dari<input type="date" name="from" value="${trxFilter.from}"></label>
      <label class="field" style="flex:1;min-width:130px">Sampai<input type="date" name="to" value="${trxFilter.to}"></label>
      <label class="field" style="flex:1;min-width:130px">Kasir<select name="userId"><option value="">Semua</option>${users.map((u) => `<option value="${u.id}" ${String(u.id) === String(trxFilter.userId) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <label class="field" style="flex:1;min-width:130px">Status<select name="status"><option value="">Semua</option><option value="paid" ${trxFilter.status === 'paid' ? 'selected' : ''}>Lunas</option><option value="void" ${trxFilter.status === 'void' ? 'selected' : ''}>Dibatalkan</option></select></label>
      <button class="btn primary">Tampilkan</button>
    </form>
    <div class="grid grid-2">
      <div class="card"><h2>Daftar transaksi <span class="muted small">(${paid.length} lunas · ${rp(paid.reduce((s, t) => s + t.total, 0))})</span></h2>
        <div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Kasir</th><th>Pesanan</th><th class="r">Total</th><th></th></tr></thead><tbody>
        ${list.length ? list.map((t) => `<tr class="${t.status === 'void' ? 'void' : ''}">
          <td class="small">${trxFilter.from !== trxFilter.to ? fmtDate(t.local_date) + '<br>' : ''}${esc(t.local_time.slice(0, 5))}</td>
          <td>${esc(t.kasir)}</td>
          <td class="small">${t.items.map((i) => `${i.qty}× ${esc(i.name)}`).join(', ')}<br><span class="pill">${PAY_LABEL[t.payment_method]}</span>
            ${t.status === 'void' ? `<span class="pill bad" style="text-decoration:none">Batal oleh ${esc(t.voided_by_name)}: ${esc(t.void_reason)}</span>` : ''}</td>
          <td class="r">${rp(t.total)}</td>
          <td class="r"><div class="row" style="justify-content:flex-end;flex-wrap:nowrap"><button class="btn sm" data-detail="${t.id}">Detail</button>${t.status === 'paid' ? `<button class="btn sm danger" data-void="${t.id}">Batal</button>` : ''}</div></td></tr>`).join('')
          : '<tr><td colspan="5" class="empty">Tidak ada transaksi.</td></tr>'}
        </tbody></table></div></div>
      <div class="card"><h2>Laporan tutup kasir</h2>
        ${closings.length ? `<div class="stack" style="gap:8px">${closings.map((c) => `<div class="trx">
          <div class="trx-head"><div><strong>${esc(c.kasir)}</strong> <span class="small muted">${fmtDate(c.local_date)} ${esc(c.local_time.slice(0, 5))}</span></div><strong>${rp(c.total_sales)}</strong></div>
          <div class="small">${c.trx_count} transaksi${c.expense_cash ? ` · pengeluaran laci ${rp(c.expense_cash)}` : ''} · tunai seharusnya <strong>${rp(c.expected_cash)}</strong>, disetor <strong>${rp(c.actual_cash)}</strong></div>
          <div class="row">${diffPill(c.difference)}${c.note ? `<span class="small muted">“${esc(c.note)}”</span>` : ''}</div></div>`).join('')}</div>`
        : '<div class="empty">Belum ada kasir yang tutup kasir di periode ini.</div>'}
      </div>
    </div>`;
  bindTrxActions(view, list, () => pageTransaksi(view).catch(fail));
  view.querySelector('#f').addEventListener('submit', (e) => {
    e.preventDefault();
    Object.assign(trxFilter, Object.fromEntries(new FormData(e.target)));
    if (trxFilter.from > trxFilter.to) return toast('Tanggal awal harus sebelum tanggal akhir', true);
    pageTransaksi(view).catch(fail);
  });
}

// ---------- pengeluaran & kas (kasir & pemilik) ----------
const KIND = {
  bahan: 'Belanja bahan', operasional: 'Biaya operasional', aset: 'Beli peralatan', prive: 'Ambil uang pribadi',
  modal: 'Tambahan modal', pendapatan_lain: 'Pendapatan lain',
};
const KIND_HELP = {
  bahan: 'teh, gula, sirup, susu, cup, es batu. Tidak mengurangi laba lagi karena sudah dihitung lewat HPP.',
  operasional: 'gaji, sewa, listrik, gas, air, kebersihan, promosi. Mengurangi laba.',
  aset: 'blender, freezer, gerobak, dispenser: barang yang dipakai lama. Tidak mengurangi laba bulan ini.',
  prive: 'uang usaha yang dipakai untuk keperluan pribadi. Bukan biaya usaha.',
  modal: 'uang pribadi yang dimasukkan ke usaha. Bukan pendapatan.',
  pendapatan_lain: 'pemasukan di luar penjualan menu, mis. jual kardus bekas, sewa tempat titip. Menambah laba.',
};
const OUT_KINDS = ['bahan', 'operasional', 'aset', 'prive'];
const IN_KINDS = ['modal', 'pendapatan_lain'];
const isIn = (e) => IN_KINDS.includes(e.kind);
const expFilter = { from: null, to: null, mode: 'keluar' };
const SOURCE_LABEL = { laci: 'Uang laci kasir', pemilik: 'Uang pemilik / rekening' };

async function pagePengeluaran(view) {
  const owner = state.user.role === 'owner';
  if (owner) { expFilter.from ||= `${state.today.slice(0, 7)}-01`; expFilter.to ||= state.today; }
  const mode = owner ? expFilter.mode : 'keluar';
  const [list, allCats] = await Promise.all([
    rpc('expenses', owner ? { p_from: expFilter.from, p_to: expFilter.to } : {}),
    rpc('expense_categories'),
  ]);
  const kinds = mode === 'masuk' ? IN_KINDS : owner ? OUT_KINDS : OUT_KINDS.filter((k) => k !== 'prive');
  const cats = allCats.filter((c) => kinds.includes(c.kind));
  const kindOf = new Map(allCats.map((c) => [c.name.toLowerCase(), c.kind]));
  const active = list.filter((e) => e.status === 'active');
  const out = active.filter((e) => !isIn(e));
  const inn = active.filter(isIn);
  const sum = (arr) => arr.reduce((s, e) => s + e.amount, 0);
  const fromLaci = out.filter((e) => e.source === 'laci');
  const byKind = OUT_KINDS.map((k) => ({ name: KIND[k], total: sum(out.filter((e) => e.kind === k)) })).filter((x) => x.total);
  const period = owner ? (expFilter.from === expFilter.to ? fmtDate(expFilter.from) : `${fmtDate(expFilter.from)} – ${fmtDate(expFilter.to)}`) : 'hari ini';

  view.innerHTML = `
    <div class="page-head"><h1>${owner ? 'Pengeluaran & Kas' : 'Pengeluaran'}</h1>
      ${owner ? `<button class="btn" data-csv-exp data-from="${expFilter.from}" data-to="${expFilter.to}">⬇ Unduh (CSV)</button>` : `<span class="muted">${fmtDateDay(state.today)}</span>`}</div>
    <div class="grid grid-2">
      <form class="card stack" id="f">
        ${owner ? `<div class="chips">${[['keluar', '⬆ Uang keluar'], ['masuk', '⬇ Uang masuk']].map(([k, v]) => `<button type="button" class="chip ${mode === k ? 'active' : ''}" data-mode="${k}">${v}</button>`).join('')}</div>` : ''}
        <h2>${mode === 'masuk' ? 'Catat uang masuk (selain penjualan)' : 'Catat pengeluaran'}</h2>
        <div class="chips">${cats.slice(0, 8).map((c) => `<button type="button" class="chip" data-cat="${esc(c.name)}" data-kind="${c.kind}">${esc(c.name)}</button>`).join('')}</div>
        <label class="field">Jenis
          <select name="kind">${kinds.map((k) => `<option value="${k}">${KIND[k]}</option>`).join('')}</select></label>
        <div class="small muted" id="kindHelp" style="margin-top:-6px"></div>
        <label class="field">Nama / kategori<input type="text" name="category" list="expcats" required maxlength="40" placeholder="${mode === 'masuk' ? 'mis. Tambahan modal' : 'mis. Es batu'}"></label>
        <datalist id="expcats">${cats.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
        <label class="field">Jumlah (Rp)<input type="tel" inputmode="numeric" name="amount" required placeholder="0"></label>
        <label class="field">Keterangan (opsional)<input type="text" name="description" maxlength="140" placeholder="${mode === 'masuk' ? 'mis. dari tabungan' : 'mis. 2 balok es, beli di Pak Udin'}"></label>
        ${owner && mode === 'keluar' ? `
          <label class="field">Dibayar pakai
            <select name="source"><option value="pemilik">Uang pemilik / rekening (tidak memengaruhi laci)</option><option value="laci">Uang laci kasir</option></select></label>` : ''}
        ${owner ? `<label class="field">Tanggal<input type="date" name="date" value="${state.today}" max="${state.today}"></label>`
        : '<div class="alert ok small">Pengeluaran ini dibayar dari uang laci, dan otomatis dikurangkan dari setoran saat Tutup Kasir. Simpan struk/nota belanja untuk pemilik.</div>'}
        <button class="btn primary lg block">Simpan</button>
      </form>
      <div class="stack" style="gap:12px">
        ${owner ? `<form class="card row" id="filter" style="align-items:flex-end">
          <label class="field" style="flex:1;min-width:130px">Dari<input type="date" name="from" value="${expFilter.from}"></label>
          <label class="field" style="flex:1;min-width:130px">Sampai<input type="date" name="to" value="${expFilter.to}"></label>
          <button class="btn primary">Tampilkan</button></form>` : ''}
        <div class="card stat"><div class="label">Total pengeluaran ${period}</div>
          <div class="value">${rp(sum(out))}</div>
          <div class="stat-split"><span class="k">Dari laci kasir</span><span class="v">${rp(sum(fromLaci))}</span>
            <span class="k">Dari uang pemilik</span><span class="v">${rp(sum(out) - sum(fromLaci))}</span>
            ${owner ? `<span class="k">Uang masuk (selain penjualan)</span><span class="v">${rp(sum(inn))}</span>` : ''}</div></div>
        ${owner && byKind.length ? `<div class="card"><h2>Per jenis</h2>${hbars(byKind, { cls: 's2' })}</div>` : ''}
      </div>
    </div>
    <div class="card" style="margin-top:12px"><h2>Daftar catatan</h2>
      <div class="table-wrap"><table><thead><tr><th>Waktu</th><th>Keterangan</th>${owner ? '<th>Oleh</th>' : ''}<th class="r">Jumlah</th><th></th></tr></thead><tbody>
      ${list.length ? list.map((e) => `<tr class="${e.status === 'deleted' ? 'void' : ''}">
        <td class="small">${owner ? fmtDate(e.local_date) + '<br>' : ''}${esc(e.local_time.slice(0, 5))}</td>
        <td><strong>${esc(e.category)}</strong>${e.description ? `<div class="small muted">${esc(e.description)}</div>` : ''}
          <span class="pill ${isIn(e) ? 'ok' : ''}">${KIND[e.kind] || e.kind}</span>${isIn(e) ? '' : `<span class="pill">${SOURCE_LABEL[e.source]}</span>`}
          ${e.status === 'deleted' ? `<span class="pill bad" style="text-decoration:none">Dihapus oleh ${esc(e.deleted_by_name)}</span>` : (e.closing_id ? '<span class="pill ok">Sudah tutup kasir</span>' : '')}</td>
        ${owner ? `<td>${esc(e.user_name)}</td>` : ''}
        <td class="r ${isIn(e) ? 'delta-up' : ''}">${isIn(e) ? '+' : ''}${rp(e.amount)}</td>
        <td class="r">${e.status === 'active' && (owner || !e.closing_id) ? `<button class="btn sm danger" data-del="${e.id}">Hapus</button>` : ''}</td></tr>`).join('')
        : `<tr><td colspan="${owner ? 5 : 4}" class="empty">Belum ada catatan.</td></tr>`}
      </tbody></table></div></div>`;

  bindCsv(view, '[data-csv-exp]', exportExpenses);
  const f = view.querySelector('#f');
  const amount = f.querySelector('[name=amount]');
  const kindIn = f.querySelector('[name=kind]');
  const catIn = f.querySelector('[name=category]');
  const help = f.querySelector('#kindHelp');
  const showHelp = () => { help.textContent = KIND_HELP[kindIn.value]; };
  kindIn.addEventListener('change', showHelp); showHelp();
  catIn.addEventListener('input', () => {
    const k = kindOf.get(catIn.value.trim().toLowerCase());
    if (k && kinds.includes(k)) { kindIn.value = k; showHelp(); }
  });
  amount.addEventListener('input', () => {
    const digits = amount.value.replace(/\D/g, '');
    amount.value = digits ? Number(digits).toLocaleString('id-ID') : '';
  });
  f.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { expFilter.mode = b.dataset.mode; pagePengeluaran(view).catch(fail); }));
  f.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => {
    catIn.value = b.dataset.cat;
    kindIn.value = b.dataset.kind; showHelp();
    amount.focus();
  }));
  const dateIn = f.querySelector('[name=date]');
  const srcIn = f.querySelector('[name=source]');
  if (dateIn && srcIn) {
    // pengeluaran dari laci hanya untuk hari ini (karena memengaruhi setoran kasir)
    const sync = () => { if (srcIn.value === 'laci') { dateIn.value = state.today; dateIn.disabled = true; } else dateIn.disabled = false; };
    srcIn.addEventListener('change', sync); sync();
  }
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    const amt = Number(String(fd.get('amount')).replace(/\D/g, ''));
    if (!amt) return toast('Isi jumlahnya', true);
    const btn = f.querySelector('button.primary');
    btn.disabled = true;
    try {
      await rpc('add_expense', {
        p_category: fd.get('category'), p_description: fd.get('description'), p_amount: amt, p_kind: kindIn.value,
        p_source: srcIn ? srcIn.value : (owner ? 'pemilik' : 'laci'), p_date: dateIn && !dateIn.disabled ? dateIn.value : null,
      });
      toast(`${KIND[kindIn.value]} ${rp(amt)} tersimpan`);
      pagePengeluaran(view).catch(fail);
    } catch (err) { fail(err); btn.disabled = false; }
  });
  view.querySelector('#filter')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    if (fd.get('from') > fd.get('to')) return toast('Tanggal awal harus sebelum tanggal akhir', true);
    expFilter.from = fd.get('from'); expFilter.to = fd.get('to');
    pagePengeluaran(view).catch(fail);
  });
  view.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const item = list.find((x) => x.id === Number(b.dataset.del));
    modal(`<h2>Hapus catatan?</h2><p>${esc(item.category)} · <strong>${rp(item.amount)}</strong></p>
      <p class="small muted">Catatan tetap terlihat oleh pemilik sebagai "dihapus".</p>
      <div class="actions"><button class="btn" data-close>Batal</button><button class="btn danger" id="yes">Hapus</button></div>`, (m, close) => {
      m.querySelector('#yes').addEventListener('click', async () => {
        try { await rpc('delete_expense', { p_id: item.id }); close(); toast('Catatan dihapus'); pagePengeluaran(view).catch(fail); } catch (err) { fail(err); }
      });
    });
  }));
}

const marginPct = (price, hpp) => (price ? Math.round(((price - hpp) / price) * 100) : 0);
const rpDec = (n) => 'Rp' + Number(n).toLocaleString('id-ID', { maximumFractionDigits: Number(n) < 10 ? 2 : 0 });
const numIn = (v) => Number(String(v ?? '').trim().replace(/\./g, '').replace(',', '.')); // "1.000" -> 1000, "0,5" -> 0.5
const UNIT = { gram: 'gram', ml: 'ml', pcs: 'pcs' };
function hppCell(p) {
  if (p.hpp === null || p.hpp === undefined) return '<span class="pill bad">Belum diisi</span>';
  const m = marginPct(p.price, p.hpp);
  return `${rp(p.hpp)} <span class="small muted">· untung ${rp(p.price - p.hpp)} (${String(m).replace('-', '−')}%)</span>`;
}

// ---------- OWNER: menu ----------
async function pageMenu(view) {
  const list = await rpc('products', { p_all: true });
  const cats = [...new Set(list.map((p) => p.category))];
  const noHpp = list.filter((p) => p.active && (p.hpp === null || p.hpp === undefined)).length;
  view.innerHTML = `
    <div class="page-head"><h1>Menu & Harga</h1><div class="row"><a class="btn" href="#/bahan">🧮 Bahan & HPP</a><button class="btn primary" id="add">+ Tambah menu</button></div></div>
    ${noHpp ? `<div class="alert" style="margin-bottom:12px">⚠ ${noHpp} menu belum punya HPP (modal per porsi), jadi laba di laporan belum akurat. Isi lewat tombol <strong>Ubah</strong> atau atur resep di <a href="#/bahan">Bahan & HPP</a>.</div>` : ''}
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>Menu</th><th>Kategori</th><th class="r">Harga</th><th>HPP</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.length ? list.map((p) => `<tr><td><strong>${esc(p.name)}</strong></td><td>${esc(p.category)}</td><td class="r">${rp(p.price)}</td>
        <td class="small">${hppCell(p)}${p.has_recipe ? ' <span class="pill">resep</span>' : ''}</td>
        <td>${p.active ? '<span class="pill ok">Dijual</span>' : '<span class="pill">Disembunyikan</span>'}</td>
        <td class="r"><button class="btn sm" data-edit="${p.id}">Ubah</button></td></tr>`).join('') : '<tr><td colspan="6" class="empty">Belum ada menu.</td></tr>'}</tbody>
    </table></div>
    <p class="small muted">Mengubah harga atau HPP tidak mengubah transaksi lama. Menu yang tidak dijual lagi cukup disembunyikan agar laporan lama tetap utuh.</p></div>`;
  const form = (p = {}) => modal(`<h2>${p.id ? 'Ubah menu' : 'Tambah menu'}</h2>
    <form class="stack">
      <label class="field">Nama menu / varian<input type="text" name="name" required maxlength="60" value="${esc(p.name || '')}" placeholder="mis. Es Teh Leci Jumbo"></label>
      <label class="field">Kategori<input type="text" name="category" list="catlist" maxlength="40" value="${esc(p.category || cats[0] || 'Es Teh')}"></label>
      <datalist id="catlist">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <label class="field">Harga jual (Rp)<input type="number" name="price" required min="0" step="500" value="${p.price ?? ''}"></label>
      ${p.has_recipe ? `<div class="alert ok small">HPP dihitung dari resep: <strong>${rp(p.hpp)}</strong>. Ubah takarannya di <a href="#/bahan">Bahan & HPP</a>.</div>`
        : `<label class="field">HPP / modal per porsi (Rp, opsional)<input type="number" name="hpp" min="0" step="50" value="${p.hpp_manual ?? ''}" placeholder="mis. 2500"></label>
           <div class="small muted" style="margin-top:-6px">Perkiraan biaya bahan untuk 1 porsi (teh, gula, cup, es, dll.). Lebih akurat lagi bila diatur lewat resep di <a href="#/bahan">Bahan & HPP</a>.</div>`}
      ${p.id ? `<label class="check"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Tampilkan di kasir (dijual)</label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div>
    </form>`, (m, close) => {
    m.querySelector('a[href="#/bahan"]')?.addEventListener('click', close);
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const hpp = p.has_recipe ? (p.hpp_manual ?? null) : (String(f.get('hpp') ?? '').trim() === '' ? null : Number(f.get('hpp')));
      try {
        await rpc('save_product', { p_id: p.id || null, p_name: f.get('name'), p_category: f.get('category'), p_price: Number(f.get('price')), p_active: p.id ? !!f.get('active') : true, p_hpp_manual: hpp });
        close(); toast('Menu disimpan'); pageMenu(view).catch(fail);
      } catch (err) { fail(err); }
    });
  });
  view.querySelector('#add').addEventListener('click', () => form());
  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => form(list.find((p) => p.id === Number(b.dataset.edit)))));
}

// ---------- OWNER: bahan & HPP ----------
async function pageBahan(view) {
  const d = await rpc('hpp_data');
  const ing = new Map(d.ingredients.map((g) => [g.id, g]));
  const prods = d.products.filter((p) => p.active);
  view.innerHTML = `
    <div class="page-head"><h1>Bahan & HPP</h1></div>
    <div class="alert ok small" style="margin-bottom:12px"><strong>HPP</strong> (harga pokok penjualan) = modal bahan untuk 1 porsi.
      Caranya: <strong>1)</strong> isi daftar bahan beserta harga belinya, <strong>2)</strong> atur takaran tiap menu.
      Aplikasi menghitung HPP sendiri, dan setiap penjualan otomatis tercatat bersama HPP-nya sehingga laba bersih di laporan akurat.</div>
    ${d.fillable ? `<div class="alert" style="margin-bottom:12px">⚠ Ada <strong>${d.fillable}</strong> item yang sudah terjual sebelum HPP-nya diisi.
      <button class="btn sm primary" id="apply" style="margin-left:6px">Isi HPP penjualan lama</button>
      <div class="small muted">Memakai HPP menu saat ini. Penjualan yang sudah punya HPP tidak berubah.</div></div>`
      : d.missing ? `<div class="alert small" style="margin-bottom:12px">${d.missing} item terjual belum punya HPP karena menunya belum punya HPP.</div>` : ''}
    <div class="card" style="margin-bottom:12px">
      <div class="row" style="justify-content:space-between;margin-bottom:8px"><h2>1. Daftar bahan</h2><button class="btn primary sm" id="addIng">+ Tambah bahan</button></div>
      <div class="table-wrap"><table><thead><tr><th>Bahan</th><th class="r">Harga beli</th><th class="r">Isi</th><th class="r">Per satuan</th><th class="r">Dipakai</th><th></th></tr></thead><tbody>
      ${d.ingredients.length ? d.ingredients.map((g) => `<tr class="${g.active ? '' : 'void'}"><td><strong>${esc(g.name)}</strong>${g.active ? '' : ' <span class="pill">tidak dipakai</span>'}</td>
        <td class="r">${rp(g.pack_price)}</td><td class="r">${Number(g.pack_qty).toLocaleString('id-ID')} ${UNIT[g.unit]}</td>
        <td class="r">${rpDec(g.unit_cost)}/${UNIT[g.unit]}</td><td class="r">${g.used} menu</td>
        <td class="r"><button class="btn sm" data-ing="${g.id}">Ubah</button></td></tr>`).join('')
        : '<tr><td colspan="6" class="empty">Belum ada bahan. Contoh: Teh Rp20.000 isi 1.000 gram, Cup Rp45.000 isi 100 pcs.</td></tr>'}
      </tbody></table></div>
      <p class="small muted">Harga bahan naik? Cukup ubah harganya di sini. HPP semua menu ikut terhitung ulang untuk penjualan berikutnya.</p>
    </div>
    <div class="card">
      <h2>2. HPP per menu</h2>
      <div class="table-wrap"><table><thead><tr><th>Menu</th><th class="r">Harga</th><th>HPP & untung per porsi</th><th></th></tr></thead><tbody>
      ${prods.length ? prods.map((p) => `<tr><td><strong>${esc(p.name)}</strong><div class="small muted">${p.recipe.length ? p.recipe.map((r) => `${Number(r.qty).toLocaleString('id-ID')} ${UNIT[ing.get(r.ingredient_id)?.unit] || ''} ${esc(ing.get(r.ingredient_id)?.name || '')}`).join(' · ') : (p.hpp_manual !== null ? 'HPP diketik langsung' : '')}</div></td>
        <td class="r">${rp(p.price)}</td><td class="small">${hppCell(p)}</td>
        <td class="r"><button class="btn sm" data-recipe="${p.id}">${p.recipe.length ? 'Ubah resep' : 'Atur resep'}</button></td></tr>`).join('')
        : '<tr><td colspan="4" class="empty">Belum ada menu.</td></tr>'}
      </tbody></table></div>
    </div>`;

  const reload = () => pageBahan(view).catch(fail);
  view.querySelector('#apply')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { const r = await rpc('apply_cost'); toast(`HPP diisi untuk ${r.updated} item`); reload(); } catch (err) { fail(err); }
  });

  const ingForm = (g = null) => modal(`<h2>${g ? 'Ubah bahan' : 'Tambah bahan'}</h2>
    <form class="stack">
      <label class="field">Nama bahan<input type="text" name="name" required maxlength="60" value="${esc(g?.name || '')}" placeholder="mis. Gula pasir"></label>
      <label class="field">Satuan takaran
        <select name="unit">${Object.keys(UNIT).map((u) => `<option value="${u}" ${g?.unit === u ? 'selected' : ''}>${u === 'gram' ? 'gram (1 kg = 1.000 gram)' : u === 'ml' ? 'ml (1 liter = 1.000 ml)' : 'pcs / buah'}</option>`).join('')}</select></label>
      <div class="row">
        <label class="field" style="flex:1;min-width:120px">Harga beli (Rp)<input type="tel" inputmode="numeric" name="price" required value="${g ? g.pack_price.toLocaleString('id-ID') : ''}" placeholder="mis. 18.000"></label>
        <label class="field" style="flex:1;min-width:120px">Isi per kemasan<input type="text" inputmode="decimal" name="qty" required value="${g ? Number(g.pack_qty).toLocaleString('id-ID') : ''}" placeholder="mis. 1.000"></label>
      </div>
      <div class="change" id="per"><span>Harga per satuan</span><span class="num">–</span></div>
      ${g ? `<label class="check"><input type="checkbox" name="active" ${g.active ? 'checked' : ''}> Masih dipakai</label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div>
    </form>`, (m, close) => {
    const f = m.querySelector('form');
    const calc = () => {
      const price = numIn(f.price.value); const qty = numIn(f.qty.value);
      m.querySelector('#per .num').textContent = price >= 0 && qty > 0 ? `${rpDec(price / qty)} / ${UNIT[f.unit.value]}` : '–';
    };
    f.price.addEventListener('input', () => { const v = f.price.value.replace(/\D/g, ''); f.price.value = v ? Number(v).toLocaleString('id-ID') : ''; calc(); });
    f.qty.addEventListener('input', calc); f.unit.addEventListener('change', calc); calc();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const qty = numIn(f.qty.value);
      if (!(qty > 0)) return toast('Isi per kemasan harus lebih dari 0', true);
      try {
        await rpc('save_ingredient', { p_id: g ? g.id : null, p_name: f.name.value, p_unit: f.unit.value, p_pack_price: numIn(f.price.value), p_pack_qty: qty, p_active: g ? f.active.checked : true });
        close(); toast('Bahan disimpan'); reload();
      } catch (err) { fail(err); }
    });
  });
  view.querySelector('#addIng').addEventListener('click', () => ingForm());
  view.querySelectorAll('[data-ing]').forEach((b) => b.addEventListener('click', () => ingForm(ing.get(Number(b.dataset.ing)))));

  const recipeForm = (p) => {
    const usable = d.ingredients.filter((g) => g.active || p.recipe.some((r) => r.ingredient_id === g.id));
    if (!usable.length) return toast('Tambahkan bahan dulu di daftar bahan', true);
    let rows = p.recipe.map((r) => ({ id: r.ingredient_id, qty: String(Number(r.qty)).replace('.', ',') }));
    if (!rows.length) rows = [{ id: usable[0].id, qty: '' }];
    modal(`<h2>Resep ${esc(p.name)}</h2>
      <p class="small muted" style="margin-top:0">Takaran untuk <strong>1 porsi</strong>. Masukkan juga cup, sedotan, plastik, dan es batu bila ingin dihitung.</p>
      <div class="stack" id="rows" style="gap:8px"></div>
      <button type="button" class="btn sm" id="addRow" style="margin-top:8px">+ Tambah bahan</button>
      <table style="margin-top:12px"><tbody>
        <tr><td>HPP per porsi</td><td class="r"><strong id="tHpp">–</strong></td></tr>
        <tr><td>Harga jual</td><td class="r">${rp(p.price)}</td></tr>
        <tr><td>Untung per porsi</td><td class="r"><strong id="tUntung">–</strong></td></tr>
      </tbody></table>
      <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary" id="save">Simpan resep</button></div>`, (m, close) => {
      const rowsEl = m.querySelector('#rows');
      const totals = () => {
        const total = Math.round(rows.reduce((s, r) => s + (numIn(r.qty) || 0) * Number(ing.get(r.id)?.unit_cost || 0), 0));
        m.querySelector('#tHpp').textContent = rows.length ? rp(total) : '–';
        m.querySelector('#tUntung').textContent = rows.length ? `${rp(p.price - total)} (${String(marginPct(p.price, total)).replace('-', '−')}%)` : '–';
      };
      const draw = () => {
        rowsEl.innerHTML = rows.map((r, i) => {
          const g = ing.get(r.id);
          const cost = (numIn(r.qty) || 0) * (g ? Number(g.unit_cost) : 0);
          return `<div class="recipe-row" data-i="${i}">
            <select data-f="id">${usable.map((x) => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
            <input data-f="qty" type="text" inputmode="decimal" value="${esc(r.qty)}" placeholder="takaran" aria-label="Takaran">
            <span class="small muted">${UNIT[g?.unit] || ''}</span>
            <span class="small num" data-cost>${rp(cost)}</span>
            <button type="button" class="btn sm" data-del="${i}" aria-label="Hapus">✕</button></div>`;
        }).join('') || '<div class="empty small">Belum ada bahan. Simpan kosong untuk menghapus resep.</div>';
        totals();
        rowsEl.querySelectorAll('select').forEach((el) => el.addEventListener('change', () => { rows[el.parentElement.dataset.i].id = Number(el.value); draw(); }));
        // hitung ulang tanpa menggambar ulang, supaya kotak yang sedang diketik tidak hilang
        rowsEl.querySelectorAll('input').forEach((el) => el.addEventListener('input', () => {
          const r = rows[el.parentElement.dataset.i]; r.qty = el.value;
          el.parentElement.querySelector('[data-cost]').textContent = rp((numIn(r.qty) || 0) * Number(ing.get(r.id)?.unit_cost || 0));
          totals();
        }));
        rowsEl.querySelectorAll('[data-del]').forEach((el) => el.addEventListener('click', () => { rows.splice(Number(el.dataset.del), 1); draw(); }));
      };
      draw();
      m.querySelector('#addRow').addEventListener('click', () => {
        const unused = usable.find((g) => !rows.some((r) => r.id === g.id)) || usable[0];
        rows.push({ id: unused.id, qty: '' }); draw();
        rowsEl.querySelector('[data-i]:last-child input')?.focus();
      });
      m.querySelector('#save').addEventListener('click', async () => {
        m.querySelectorAll('#rows input').forEach((el) => { rows[el.parentElement.dataset.i].qty = el.value; });
        const items = rows.map((r) => ({ ingredientId: r.id, qty: Math.round(numIn(r.qty) * 1000) / 1000 }));
        if (items.some((x) => !(x.qty > 0))) return toast('Isi takaran setiap bahan (lebih dari 0)', true);
        try { const r = await rpc('save_recipe', { p_product_id: p.id, p_items: items }); close(); toast(items.length ? `HPP ${p.name}: ${rp(r.hpp)}` : 'Resep dihapus'); reload(); } catch (err) { fail(err); }
      });
    });
  };
  view.querySelectorAll('[data-recipe]').forEach((b) => b.addEventListener('click', () => recipeForm(d.products.find((p) => p.id === Number(b.dataset.recipe)))));
}

// ---------- OWNER: karyawan ----------
async function pageKaryawan(view) {
  const list = await rpc('users');
  view.innerHTML = `
    <div class="page-head"><h1>Karyawan</h1><button class="btn primary" id="add">+ Tambah karyawan</button></div>
    <div class="card"><div class="table-wrap"><table>
      <thead><tr><th>Nama</th><th>Peran</th><th>Status</th><th></th></tr></thead>
      <tbody>${list.map((u) => `<tr><td><strong>${esc(u.name)}</strong></td><td>${u.role === 'owner' ? 'Pemilik' : 'Kasir'}</td>
        <td>${u.active ? '<span class="pill ok">Aktif</span>' : '<span class="pill">Nonaktif</span>'}</td>
        <td class="r"><button class="btn sm" data-edit="${u.id}">Ubah / Reset PIN</button></td></tr>`).join('')}</tbody>
    </table></div>
    <p class="small muted">Setiap karyawan login dengan PIN sendiri, sehingga setiap penjualan tercatat atas nama kasir yang melayani.</p></div>`;
  const form = (u = null) => modal(`<h2>${u ? 'Ubah karyawan' : 'Tambah karyawan'}</h2>
    <form class="stack">
      <label class="field">Nama<input type="text" name="name" required maxlength="40" value="${esc(u?.name || '')}"></label>
      ${u ? '' : '<label class="field">Peran<select name="role"><option value="kasir">Kasir</option><option value="owner">Pemilik (akses semua laporan)</option></select></label>'}
      <label class="field">${u ? 'PIN baru (kosongkan jika tidak diubah)' : 'PIN (4–6 angka)'}<input type="password" inputmode="numeric" name="pin" pattern="\\d{4,6}" ${u ? '' : 'required'}></label>
      ${u && u.id !== state.user.id ? `<label class="check"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> Akun aktif (bisa login)</label>` : ''}
      <div class="actions"><button type="button" class="btn" data-close>Batal</button><button class="btn primary">Simpan</button></div>
    </form>`, (m, close) => {
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const body = { name: f.get('name') };
      if (f.get('pin')) body.pin = f.get('pin');
      if (!u) body.role = f.get('role');
      else if (u.id !== state.user.id) body.active = !!f.get('active');
      try {
        await rpc('save_user', { p_id: u ? u.id : null, p_name: body.name, p_role: body.role || 'kasir', p_pin: body.pin || null, p_active: body.active ?? null });
        close(); toast('Data karyawan disimpan'); pageKaryawan(view).catch(fail);
      } catch (err) { fail(err); }
    });
  });
  view.querySelector('#add').addEventListener('click', () => form());
  view.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => form(list.find((u) => u.id === Number(b.dataset.edit)))));
}

// ---------- akun ----------
const TIMEZONES = [['Asia/Jakarta', 'WIB — Jawa, Sumatra, Kalimantan Barat & Tengah'], ['Asia/Makassar', 'WITA — Bali, NTB, NTT, Sulawesi, Kalimantan Selatan & Timur'], ['Asia/Jayapura', 'WIT — Maluku, Papua']];
function pageAkun(view) {
  const owner = state.user.role === 'owner';
  view.innerHTML = `
    <div class="page-head"><h1>Akun</h1></div>
    ${owner ? `<div class="card more-links-card" style="margin-bottom:12px"><h2>Kelola</h2><div class="more-links">
      <a class="btn" href="#/menu">🥤 Menu & Harga</a><a class="btn" href="#/bahan">🧮 Bahan & HPP</a><a class="btn" href="#/karyawan">👥 Karyawan</a></div></div>` : ''}
    <div class="grid grid-2">
      <div class="card stack"><h2>${esc(state.user.name)}</h2><div class="muted">${owner ? 'Pemilik' : 'Kasir'}</div>
        <button class="btn danger" id="logout">Keluar / ganti kasir</button></div>
      <form class="card stack" id="pin"><h2>Ganti PIN</h2>
        <label class="field">PIN lama<input type="password" inputmode="numeric" name="oldPin" required></label>
        <label class="field">PIN baru (4–6 angka)<input type="password" inputmode="numeric" name="newPin" pattern="\\d{4,6}" required></label>
        <button class="btn primary">Simpan PIN</button></form>
      ${owner ? `<form class="card stack" id="shop"><h2>Pengaturan usaha</h2>
        <label class="field">Nama usaha<input type="text" name="shopName" required maxlength="60" value="${esc(state.shopName)}"></label>
        <label class="field">Zona waktu toko (menentukan pergantian hari di laporan)
          <select name="timezone">${TIMEZONES.map(([v, l]) => `<option value="${v}" ${v === (state.timezone || 'Asia/Jakarta') ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button class="btn primary">Simpan</button></form>` : ''}
    </div>`;
  view.querySelector('#logout').addEventListener('click', async () => {
    const waiting = myQueue().length;
    if (waiting) {
      const ok = await promptModal({ title: `${waiting} transaksi belum terkirim`, label: 'Transaksi ini tetap tersimpan di HP dan akan dikirim saat Anda masuk lagi. Ketik KELUAR untuk lanjut.', okText: 'Keluar', danger: true });
      if ((ok || '').toUpperCase() !== 'KELUAR') return;
    }
    try { await rpc('logout'); } catch { /* tetap keluar walau offline */ }
    saveLS(STORE.token, null); saveLS(STORE.user, null);
    state.user = null; state.cart.clear(); location.hash = ''; render();
  });
  view.querySelector('#pin').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try { await rpc('change_pin', { p_old_pin: f.get('oldPin'), p_new_pin: f.get('newPin') }); e.target.reset(); toast('PIN diganti'); } catch (err) { fail(err); }
  });
  view.querySelector('#shop')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = await rpc('save_settings', { p_shop_name: f.get('shopName'), p_timezone: f.get('timezone') });
      state.shopName = r.shopName; state.timezone = r.timezone; toast('Disimpan'); render();
    } catch (err) { fail(err); }
  });
}

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
boot();
