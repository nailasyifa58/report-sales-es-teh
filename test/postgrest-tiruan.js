'use strict';
// Tiruan kecil Supabase untuk mencoba aplikasi secara lokal tanpa akun Supabase:
//   * POST /rest/v1/rpc/<fungsi>  -> memanggil public.<fungsi> sebagai peran anon (seperti Data API)
//   * file lain                   -> disajikan dari folder repo (seperti GitHub Pages)
// Jalankan: DATABASE_URL=postgres://... node test/postgrest-tiruan.js   lalu buka http://localhost:54321
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { createPool, rpc } = require('./rpc');

const PORT = Number(process.env.PORT) || 54321;
const ROOT = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png' };
const pool = createPool();
let offline = false; // untuk menguji mode offline: POST /__offline {"on": true}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  const body = await new Promise((ok) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => ok(b)); });

  if (url.pathname === '/__offline' && req.method === 'POST') {
    offline = !!JSON.parse(body || '{}').on;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ offline }));
  }
  const m = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname);
  if (m && req.method === 'POST') {
    if (offline) { req.socket.destroy(); return; }
    if (!req.headers.apikey) { res.writeHead(401, { 'Content-Type': 'application/json' }); return res.end('{"message":"No API key found in request"}'); }
    try {
      const r = await rpc(pool, m[1], body ? JSON.parse(body) : {}, { now: process.env.KASIR_TEST_NOW });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(r));
    } catch (e) {
      res.writeHead(e.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(e.body || { message: String(e.message) }));
    }
  }
  if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
  if (url.pathname === '/konfigurasi.js') {
    // arahkan aplikasi ke tiruan ini, bukan ke Supabase sungguhan
    res.writeHead(200, { 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
    return res.end(`const AWAN = { url: 'http://localhost:${PORT}', key: 'sb_publishable_tiruan' };\n`);
  }
  let file = path.normalize(path.join(ROOT, decodeURIComponent(url.pathname)));
  if (!file.startsWith(ROOT) || file.includes(`${path.sep}node_modules`) || file.includes(`${path.sep}.git`)) { res.writeHead(404); return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404); return res.end('Tidak ditemukan'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});

server.listen(PORT, () => console.log(`Tiruan Supabase + situs: http://localhost:${PORT}`));
