'use strict';
const path = require('node:path');
const os = require('node:os');
const { openDb } = require('./db');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;
const DB_FILE = process.env.DB_FILE || path.join(__dirname, '..', 'data', 'esteh.db');
const TZ = process.env.APP_TIMEZONE || 'Asia/Jakarta';

const db = openDb(DB_FILE);
const app = createApp({ db, timeZone: TZ });

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Aplikasi Kasir Es Teh berjalan di http://localhost:${PORT}`);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) console.log(`  Dari HP di jaringan WiFi yang sama: http://${n.address}:${PORT}`);
    }
  }
  console.log(`Database: ${DB_FILE} | Zona waktu: ${TZ}`);
});
