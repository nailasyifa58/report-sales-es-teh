'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('owner','kasir')),
      pin_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Es Teh',
      price INTEGER NOT NULL CHECK (price >= 0),
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      local_date TEXT NOT NULL,
      local_time TEXT NOT NULL,
      total INTEGER NOT NULL,
      item_count INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      cash_received INTEGER,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'paid' CHECK (status IN ('paid','void')),
      void_reason TEXT,
      voided_by INTEGER REFERENCES users(id),
      voided_at TEXT,
      closing_id INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_trx_date ON transactions(local_date);
    CREATE INDEX IF NOT EXISTS idx_trx_user ON transactions(user_id, local_date);

    CREATE TABLE IF NOT EXISTS transaction_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL REFERENCES transactions(id),
      product_id INTEGER REFERENCES products(id),
      product_name TEXT NOT NULL,
      category TEXT NOT NULL,
      price INTEGER NOT NULL,
      qty INTEGER NOT NULL,
      subtotal INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_items_trx ON transaction_items(transaction_id);

    CREATE TABLE IF NOT EXISTS closings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      local_date TEXT NOT NULL,
      local_time TEXT NOT NULL,
      trx_count INTEGER NOT NULL,
      total_sales INTEGER NOT NULL,
      expected_cash INTEGER NOT NULL,
      actual_cash INTEGER NOT NULL,
      difference INTEGER NOT NULL,
      note TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_closing_date ON closings(local_date);

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      local_date TEXT NOT NULL,
      local_time TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT,
      amount INTEGER NOT NULL CHECK (amount > 0),
      source TEXT NOT NULL CHECK (source IN ('laci','pemilik')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','deleted')),
      deleted_by INTEGER REFERENCES users(id),
      deleted_at TEXT,
      closing_id INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_exp_date ON expenses(local_date);
  `);

  // Migrasi untuk database yang dibuat sebelum fitur pengeluaran
  const closingCols = db.prepare('PRAGMA table_info(closings)').all().map((c) => c.name);
  if (!closingCols.includes('cash_sales')) db.exec('ALTER TABLE closings ADD COLUMN cash_sales INTEGER');
  if (!closingCols.includes('expense_cash')) db.exec('ALTER TABLE closings ADD COLUMN expense_cash INTEGER NOT NULL DEFAULT 0');
  if (!closingCols.includes('expense_count')) db.exec('ALTER TABLE closings ADD COLUMN expense_count INTEGER NOT NULL DEFAULT 0');
  return db;
}

module.exports = { openDb };
