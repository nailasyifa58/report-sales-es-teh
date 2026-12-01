'use strict';
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { openDb } = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;
// Di Railway, database otomatis disimpan di Volume (penyimpanan permanen) bila sudah dipasang
const DB_FILE = process.env.DB_FILE
  || (process.env.RAILWAY_VOLUME_MOUNT_PATH && path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH, 'esteh.db'))
  || path.join(__dirname, '..', 'data', 'esteh.db');
const TZ = process.env.APP_TIMEZONE || 'Asia/Jakarta';

const db = openDb(DB_FILE);
const app = createApp({ db, timeZone: TZ });

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch { /* browser bisa dibuka manual */ }
}

const server = app.listen(PORT, '0.0.0.0', () => {
  const local = `http://localhost:${PORT}`;
  console.log('');
  console.log(`  Aplikasi Kasir Es Teh sudah berjalan.`);
  console.log(`  Di komputer ini buka : ${local}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) console.log(`  Di HP (WiFi yang sama): http://${n.address}:${PORT}`);
    }
  }
  console.log(`  Database: ${DB_FILE} | Zona waktu: ${TZ}`);
  console.log('');
  if (process.env.OPEN_BROWSER) openBrowser(local);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} sudah dipakai. Kemungkinan aplikasi ini sudah berjalan di jendela lain.`);
    console.error(`  Coba buka http://localhost:${PORT} di browser.\n`);
  } else {
    console.error(err);
  }
  process.exit(1);
});
