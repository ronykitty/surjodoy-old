import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Pool } from 'pg';
import { DEFAULT_SITE_CONTENT } from './siteContent.ts';

const POSTGRES_CANDIDATES: Array<[string, string | undefined]> = [
  ['POSTGRES_URL', process.env.POSTGRES_URL],
  ['DATABASE_URL', process.env.DATABASE_URL],
  ['POSTGRES_PRISMA_URL', process.env.POSTGRES_PRISMA_URL],
  ['POSTGRES_URL_NON_POOLING', process.env.POSTGRES_URL_NON_POOLING],
  ['SUPABASE_DB_URL', process.env.SUPABASE_DB_URL],
  ['SUPABASE_DATABASE_URL', process.env.SUPABASE_DATABASE_URL],
  ['SUPABASE_POSTGRES_URL', process.env.SUPABASE_POSTGRES_URL],
  ['STORAGE_POSTGRES_URL', process.env.STORAGE_POSTGRES_URL],
];

function sanitizePostgresUrl(raw: string): { url: string; host: string; valid: boolean; reason?: string } {
  let cleaned = raw.trim().replace(/^["']|["']$/g, '');
  if (!cleaned) return { url: '', host: '', valid: false };

  if (/^https?:\/\//i.test(cleaned) && /supabase\.(co|com)/i.test(cleaned)) {
    cleaned = cleaned.replace(/^https?:\/\//i, 'postgresql://');
  }

  if (!/^postgres(ql)?:\/\//i.test(cleaned)) {
    return { url: cleaned, host: '', valid: false, reason: 'URL অবশ্যই postgresql:// দিয়ে শুরু হতে হবে।' };
  }

  if (cleaned.includes('[YOUR-DATABASE-PASSWORD]')) {
    return { url: cleaned, host: '', valid: false, reason: '[YOUR-DATABASE-PASSWORD] এর বদলে আসল পাসওয়ার্ড বসান।' };
  }

  // Safely encode password segment if user's DB password contains #, @, ?, / etc.
  const schemeMatch = cleaned.match(/^(postgres(?:ql)?:\/\/)(.+)$/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1];
    const rest = schemeMatch[2];
    const lastAt = rest.lastIndexOf('@');
    if (lastAt > 0) {
      const userInfo = rest.slice(0, lastAt);
      const hostAndDb = rest.slice(lastAt + 1);
      const firstColon = userInfo.indexOf(':');
      if (firstColon > 0) {
        const user = userInfo.slice(0, firstColon);
        const rawPass = userInfo.slice(firstColon + 1);
        let decodedPass = rawPass;
        try {
          decodedPass = decodeURIComponent(rawPass);
        } catch {
          decodedPass = rawPass;
        }
        cleaned = `${scheme}${user}:${encodeURIComponent(decodedPass)}@${hostAndDb}`;
      }
    }
  }

  try {
    const parsed = new URL(cleaned);
    const host = parsed.hostname || '';
    if (!host || host === 'base' || !host.includes('.')) {
      return { url: cleaned, host, valid: false, reason: `অবৈধ ডাটাবেজ হোস্ট (${host || 'খালি'})।` };
    }
    return { url: cleaned, host, valid: Boolean(parsed.username && host) };
  } catch {
    return { url: cleaned, host: '', valid: false, reason: 'PostgreSQL URL ফরম্যাট সঠিক নয়।' };
  }
}

function selectPostgresConfig(): {
  url: string;
  host: string;
  sourceVar: string;
  valid: boolean;
  reason?: string;
} {
  let fallbackInvalid: {
    url: string;
    host: string;
    sourceVar: string;
    valid: boolean;
    reason?: string;
  } | null = null;

  const validCandidates: Array<{
    url: string;
    host: string;
    sourceVar: string;
    valid: boolean;
    reason?: string;
  }> = [];

  for (const [name, val] of POSTGRES_CANDIDATES) {
    if (!val || !val.trim()) continue;
    const res = sanitizePostgresUrl(val);
    if (res.valid) {
      validCandidates.push({ ...res, sourceVar: name });
    } else if (!fallbackInvalid) {
      fallbackInvalid = { ...res, sourceVar: name };
    }
  }

  if (validCandidates.length > 0) {
    // Prefer IPv4-compatible Supabase pooler hosts over direct db.*.supabase.co (IPv6-only on free tier, hangs on Vercel)
    const poolerPreferred = validCandidates.find((c) => /pooler\.supabase\./i.test(c.host));
    return poolerPreferred || validCandidates[0];
  }

  return fallbackInvalid || { url: '', host: '', sourceVar: '', valid: false };
}

const SELECTED_PG = selectPostgresConfig();
const POSTGRES_CONN = SELECTED_PG.url;

export const POSTGRES_SOURCE_VAR = SELECTED_PG.sourceVar;
export const POSTGRES_HOST = SELECTED_PG.host;
export const POSTGRES_CONFIG_VALID = SELECTED_PG.valid;
export const POSTGRES_CONFIG_REASON = SELECTED_PG.reason || '';
export const IS_POSTGRES = Boolean(POSTGRES_CONN && POSTGRES_CONN.length > 0 && SELECTED_PG.valid);
export const IS_VERCEL = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);

function resolveSqlitePath(): string {
  if (IS_VERCEL) {
    return '/tmp/surjodoy.db';
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'surjodoy.db');
}

export const DB_PATH = IS_POSTGRES ? 'supabase-postgres' : resolveSqlitePath();

let sqliteDb: DatabaseSync | null = null;
let pgPool: Pool | null = null;
let initPromise: Promise<void> | null = null;

function getSqlite(): DatabaseSync {
  if (!sqliteDb) {
    sqliteDb = new DatabaseSync(resolveSqlitePath());
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
  }
  return sqliteDb;
}

function stripSslParamsFromPgUrl(conn: string): string {
  try {
    const parsed = new URL(conn);
    for (const key of ['sslmode', 'ssl', 'sslcert', 'sslkey', 'sslrootcert', 'uselibpqcompat']) {
      parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return conn;
  }
}

function getPgPool(): Pool {
  if (!pgPool) {
    const isLocal = POSTGRES_CONN.includes('localhost') || POSTGRES_CONN.includes('127.0.0.1');
    const hasSslDisable = /[?&]sslmode=disable\b/i.test(POSTGRES_CONN);
    const cleanConn = stripSslParamsFromPgUrl(POSTGRES_CONN);
    pgPool = new Pool({
      connectionString: cleanConn,
      ssl: isLocal || hasSslDisable ? false : { rejectUnauthorized: false },
      max: 5,
      connectionTimeoutMillis: 8000,
      idleTimeoutMillis: 20000,
    });
  }
  return pgPool;
}

function toPgPlaceholders(sql: string): string {
  let idx = 0;
  let inSingleQuote = false;
  let out = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      inSingleQuote = !inSingleQuote;
      out += ch;
    } else if (ch === '?' && !inSingleQuote) {
      idx += 1;
      out += `$${idx}`;
    } else {
      out += ch;
    }
  }
  return out;
}

export async function dbGet<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T | undefined> {
  if (IS_POSTGRES) {
    const pool = getPgPool();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return (res.rows[0] as T | undefined) ?? undefined;
  }
  const row = getSqlite().prepare(sql).get(...(params as never[]));
  return (row as T | undefined) ?? undefined;
}

export async function dbAll<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  if (IS_POSTGRES) {
    const pool = getPgPool();
    const res = await pool.query(toPgPlaceholders(sql), params);
    return res.rows as T[];
  }
  return getSqlite().prepare(sql).all(...(params as never[])) as T[];
}

export async function dbRun(sql: string, params: unknown[] = []): Promise<void> {
  if (IS_POSTGRES) {
    const pool = getPgPool();
    await pool.query(toPgPlaceholders(sql), params);
    return;
  }
  getSqlite().prepare(sql).run(...(params as never[]));
}

export async function dbInsert(sql: string, params: unknown[] = []): Promise<number> {
  if (IS_POSTGRES) {
    const pool = getPgPool();
    const trimmed = sql.trim().replace(/;+$/, '');
    const pgSql = /\bRETURNING\b/i.test(trimmed) ? toPgPlaceholders(trimmed) : `${toPgPlaceholders(trimmed)} RETURNING id`;
    const res = await pool.query(pgSql, params);
    return Number(res.rows[0]?.id || 0);
  }
  const res = getSqlite().prepare(sql).run(...(params as never[]));
  return Number(res.lastInsertRowid);
}

export async function runReadOnlySql(cleanedQuery: string): Promise<Array<Record<string, unknown>>> {
  if (IS_POSTGRES) {
    const pool = getPgPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN TRANSACTION READ ONLY');
      const res = await client.query(cleanedQuery);
      await client.query('COMMIT');
      return res.rows as Array<Record<string, unknown>>;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure
      }
      throw err;
    } finally {
      client.release();
    }
  }
  const roDb = new DatabaseSync(resolveSqlitePath(), { readOnly: true });
  try {
    return roDb.prepare(cleanedQuery).all() as Array<Record<string, unknown>>;
  } finally {
    roDb.close();
  }
}

export async function getDbTablesInfo(): Promise<Array<{ name: string; sql: string; count: number }>> {
  if (IS_POSTGRES) {
    const rows = await dbAll<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
    );
    const out: Array<{ name: string; sql: string; count: number }> = [];
    for (const r of rows) {
      const safeName = r.table_name.replace(/"/g, '');
      const cnt = await dbGet<{ c: string | number }>(`SELECT COUNT(*) as c FROM "${safeName}"`);
      out.push({ name: r.table_name, sql: `PostgreSQL public.${r.table_name}`, count: Number(cnt?.c || 0) });
    }
    return out;
  }

  const tables = getSqlite()
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as Array<{ name: string; sql: string }>;
  return tables.map((t) => {
    const r = getSqlite()
      .prepare(`SELECT COUNT(*) as c FROM "${t.name.replace(/"/g, '')}"`)
      .get() as { c: number };
    return { name: t.name, sql: t.sql, count: Number(r.c || 0) };
  });
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  if (!stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

interface PdfSeedPayload {
  meta: {
    lastUpdated: string;
    mottoHistorical: string;
    established: string;
    initialCapital: number;
    monthlySavingsTotal: number;
    totalCapital: number;
    pdfReportedCollected: number;
    pdfReportedDue: number;
    completedProfitNote: number;
    otherIncomeTotal: number;
    otherExpenseTotal: number;
    netOtherProfit: number;
    currentBalance: number;
    nextMonthExpectedCollection: number;
    nextMonthEstimatedRisk: number;
    nextMonthLoanableAmount: number;
  };
  founders: Array<{
    code: string;
    fullName: string;
    fatherName: string;
    nid: string;
    username: string;
    key: 'faysal' | 'noman' | 'tajul' | 'ikbal' | 'mikail';
    initialCapital: number;
    monthlySavings: number;
    totalCapital: number;
    sharePercent: number;
  }>;
  founderMonthlySavings: Array<{
    month: string;
    faysal: number;
    noman: number;
    tajul: number;
    ikbal: number;
    mikail: number;
  }>;
  otherIncome: Array<{
    serial: number;
    month: string;
    description: string;
    amount: number;
  }>;
  otherExpense: Array<{
    serial: number;
    month: string;
    description: string;
    amount: number;
  }>;
  loans: Array<{
    seq: number;
    memberNo: string;
    loanCode: string;
    name: string;
    phone: string;
    hasRealPhone: boolean;
    address: string;
    issueDate: string;
    principal: number;
    profit: number;
    totalPayable: number;
    totalPaid: number;
    remaining: number;
    status: 'active' | 'closed';
    installments: Array<{ date: string; amount: number }>;
    notes: string;
  }>;
}

const MONTH_MAP: Record<string, string> = {
  Jan: '01',
  Feb: '02',
  Mar: '03',
  Apr: '04',
  May: '05',
  Jun: '06',
  Jul: '07',
  Aug: '08',
  Sep: '09',
  Oct: '10',
  Nov: '11',
  Dec: '12',
};

function parseShortMonthToIso(label: string): string {
  const m = /^([A-Za-z]{3})-(\d{2})$/.exec(label.trim());
  if (!m) return '2025-02-01';
  const mm = MONTH_MAP[m[1]] || '01';
  return `20${m[2]}-${mm}-05`;
}

function addMonthsIso(dateStr: string, months: number): string {
  const d = new Date(dateStr || '2026-11-22');
  if (Number.isNaN(d.getTime())) return '2026-12-20';
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function loadPdfSeed(): PdfSeedPayload | null {
  const candidates = [
    path.resolve(process.cwd(), 'server', 'pdf-seed.json'),
    new URL('./pdf-seed.json', import.meta.url).pathname,
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return JSON.parse(fs.readFileSync(p, 'utf8')) as PdfSeedPayload;
    }
  }
  return null;
}

const BOOTSTRAP_VERSION = 'v2026_11_29_r1';

async function pgBatchInsert<T = Record<string, unknown>>(
  client: { query: (sql: string, params?: unknown[]) => Promise<{ rows: T[] }> },
  table: string,
  columns: string[],
  rows: unknown[][],
  suffix = '',
  chunkSize = 200
): Promise<T[]> {
  if (rows.length === 0) return [];
  const allReturned: T[] = [];
  const colList = columns.join(', ');
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    const params: unknown[] = [];
    const valueTuples: string[] = [];
    for (const row of chunk) {
      const placeholders: string[] = [];
      for (let c = 0; c < columns.length; c++) {
        params.push(row[c]);
        placeholders.push(`$${params.length}`);
      }
      valueTuples.push(`(${placeholders.join(', ')})`);
    }
    const sql = `INSERT INTO ${table} (${colList}) VALUES ${valueTuples.join(', ')}${suffix ? ` ${suffix}` : ''}`;
    const res = await client.query(sql, params);
    if (res.rows?.length) {
      allReturned.push(...res.rows);
    }
  }
  return allReturned;
}

async function initPostgresSchemaAndSeed(): Promise<boolean> {
  const pool = getPgPool();

  // Fast-path check: 1 round-trip (< 50ms) when Supabase DB is already initialized & repaired
  try {
    const boot = await dbGet<{
      bv: string | null;
      has_loan: boolean;
      has_ledger: boolean;
      has_sav: boolean;
    }>(`
      SELECT
        (SELECT value_json FROM site_settings WHERE key = 'bootstrap_version' LIMIT 1) as bv,
        EXISTS(SELECT 1 FROM loans WHERE loan_code = 'J1/25') as has_loan,
        EXISTS(SELECT 1 FROM other_ledger) as has_ledger,
        EXISTS(SELECT 1 FROM founder_monthly_savings) as has_sav
    `);
    if (boot?.bv === BOOTSTRAP_VERSION && boot.has_loan && boot.has_ledger && boot.has_sav) {
      return true;
    }
  } catch {
    // Tables may not exist yet or schema needs upgrading; fall through to full bootstrap
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      email TEXT UNIQUE,
      username TEXT UNIQUE,
      phone TEXT,
      password_hash TEXT,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      photo_url TEXT DEFAULT '',
      permissions_json TEXT DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS members (
      id BIGSERIAL PRIMARY KEY,
      member_no TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      father_or_husband TEXT DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT DEFAULT '',
      nid TEXT DEFAULT '',
      address TEXT DEFAULT '',
      occupation TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      joined_at TEXT NOT NULL,
      created_by TEXT DEFAULT 'system'
    );

    CREATE TABLE IF NOT EXISTS loans (
      id BIGSERIAL PRIMARY KEY,
      member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      loan_code TEXT UNIQUE NOT NULL,
      principal_amount DOUBLE PRECISION NOT NULL,
      interest_rate DOUBLE PRECISION NOT NULL DEFAULT 20,
      total_payable DOUBLE PRECISION NOT NULL,
      installment_amount DOUBLE PRECISION NOT NULL,
      total_installments INTEGER NOT NULL,
      paid_installments INTEGER NOT NULL DEFAULT 0,
      paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      frequency TEXT NOT NULL DEFAULT 'monthly',
      start_date TEXT NOT NULL,
      next_due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      purpose TEXT DEFAULT '',
      guarantor_name TEXT DEFAULT '',
      guarantor_phone TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS installments (
      id BIGSERIAL PRIMARY KEY,
      loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
      member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      installment_no INTEGER NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      paid_at TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      trx_id TEXT DEFAULT '',
      collected_by TEXT NOT NULL,
      receipt_no TEXT UNIQUE NOT NULL,
      notes TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS payment_requests (
      id BIGSERIAL PRIMARY KEY,
      member_id BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      loan_id BIGINT NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
      amount DOUBLE PRECISION NOT NULL,
      method TEXT NOT NULL,
      sender_phone TEXT NOT NULL,
      trx_id TEXT NOT NULL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by TEXT DEFAULT '',
      reviewed_at TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS investors (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
      investor_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      father_name TEXT DEFAULT '',
      nid TEXT DEFAULT '',
      username TEXT UNIQUE NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      initial_capital DOUBLE PRECISION NOT NULL DEFAULT 0,
      monthly_savings DOUBLE PRECISION NOT NULL DEFAULT 0,
      invested_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      share_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
      total_profit_earned DOUBLE PRECISION NOT NULL DEFAULT 0,
      profit_withdrawn DOUBLE PRECISION NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active'
    );

    CREATE TABLE IF NOT EXISTS investor_transactions (
      id BIGSERIAL PRIMARY KEY,
      investor_id BIGINT NOT NULL REFERENCES investors(id) ON DELETE CASCADE,
      tx_type TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      note TEXT DEFAULT '',
      tx_date TEXT NOT NULL,
      recorded_by TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS other_ledger (
      id BIGSERIAL PRIMARY KEY,
      entry_type TEXT NOT NULL,
      serial_no INTEGER NOT NULL DEFAULT 0,
      entry_month TEXT DEFAULT '',
      description TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id BIGSERIAL PRIMARY KEY,
      actor_email TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details TEXT NOT NULL,
      before_json TEXT DEFAULT '',
      after_json TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id BIGSERIAL PRIMARY KEY,
      member_id BIGINT,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      recipient_phone TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS founder_monthly_savings (
      id BIGSERIAL PRIMARY KEY,
      month_label TEXT UNIQUE NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      faysal DOUBLE PRECISION NOT NULL DEFAULT 0,
      noman DOUBLE PRECISION NOT NULL DEFAULT 0,
      tajul DOUBLE PRECISION NOT NULL DEFAULT 0,
      ikbal DOUBLE PRECISION NOT NULL DEFAULT 0,
      mikail DOUBLE PRECISION NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_by TEXT DEFAULT 'system',
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS username TEXT UNIQUE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS photo_url TEXT DEFAULT '';
    ALTER TABLE investors ADD COLUMN IF NOT EXISTS father_name TEXT DEFAULT '';
    ALTER TABLE investors ADD COLUMN IF NOT EXISTS nid TEXT DEFAULT '';
    ALTER TABLE investors ADD COLUMN IF NOT EXISTS initial_capital DOUBLE PRECISION NOT NULL DEFAULT 0;
    ALTER TABLE investors ADD COLUMN IF NOT EXISTS monthly_savings DOUBLE PRECISION NOT NULL DEFAULT 0;
  `);

  const existingSiteContent = await dbGet<{ key: string; updated_by?: string }>(
    "SELECT key, updated_by FROM site_settings WHERE key = 'site_content'"
  );
  if (!existingSiteContent) {
    await dbRun(
      `INSERT INTO site_settings (key, value_json, updated_by) VALUES ('site_content', ?, 'system')`,
      [JSON.stringify(DEFAULT_SITE_CONTENT)]
    );
  } else if (existingSiteContent.updated_by === 'system') {
    await dbRun(
      `UPDATE site_settings SET value_json = ?, updated_at = CURRENT_TIMESTAMP WHERE key = 'site_content' AND updated_by = 'system'`,
      [JSON.stringify(DEFAULT_SITE_CONTENT)]
    );
  }

  const existingSuper = await dbGet<{ id: number; password_hash: string | null }>(
    'SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER(?)',
    ['burhanuddinrony@gmail.com']
  );
  if (!existingSuper || !existingSuper.password_hash) {
    const defaultSuperPass = hashPassword(process.env.ADMIN_PASSCODE?.trim() || 'Surjodoy#Admin99');
    if (!existingSuper) {
      await dbRun(
        `INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
         VALUES (?, ?, ?, ?, ?, 'superadmin', ?, ?, 1)`,
        [
          'burhanuddinrony@gmail.com',
          'burhanuddinrony',
          '01700000000',
          defaultSuperPass,
          'বোরহান উদ্দিন রনি',
          '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
          JSON.stringify({ all: true, sqlConsole: true, manageRoles: true, approvePayments: true, editLoans: true, exportReports: true }),
        ]
      );
    } else {
      await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [defaultSuperPass, existingSuper.id]);
    }
  }

  const existingRomman = await dbGet<{ id: number; password_hash: string | null }>(
    'SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER(?)',
    ['rommankhan94@gmail.com']
  );
  if (!existingRomman || !existingRomman.password_hash) {
    const defaultRommanPass = hashPassword(process.env.DEFAULT_ADMIN_PASSCODE?.trim() || 'Surjodoy@2026');
    if (!existingRomman) {
      await dbRun(
        `INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
         VALUES (?, ?, ?, ?, ?, 'admin', ?, ?, 1)`,
        [
          'rommankhan94@gmail.com',
          'rommankhan94',
          '01710000094',
          defaultRommanPass,
          'রোমান খান',
          '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
          JSON.stringify({ collectInstallments: true, addMembers: true, approvePayments: true, viewReports: true, manageUsers: true, cms: true }),
        ]
      );
    } else {
      await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [defaultRommanPass, existingRomman.id]);
    }
  }

  const seedCheck = await dbGet<{ has_loan: boolean; other_cnt: string | number }>(
    `SELECT EXISTS(SELECT 1 FROM loans WHERE loan_code = 'J1/25') as has_loan,
            (SELECT COUNT(*) FROM other_ledger) as other_cnt`
  );
  if (seedCheck?.has_loan && Number(seedCheck.other_cnt || 0) > 0) return false;

  const seed = loadPdfSeed();
  if (!seed) return false;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`
      TRUNCATE TABLE installments, payment_requests, loans, members, investor_transactions, investors, other_ledger RESTART IDENTITY CASCADE
    `);
    await client.query(
      "DELETE FROM users WHERE LOWER(COALESCE(email, '')) NOT IN ('burhanuddinrony@gmail.com', 'rommankhan94@gmail.com')"
    );

    await client.query(
      `INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
       VALUES ($1, $2, $3, NULL, $4, 'admin', $5, $6, 1)`,
      [
        'faysal.admin@surjodoy.org',
        'faysal_admin',
        '01710000001',
        'মোঃ ফয়সাল (উদ্যোক্তা ও এডমিন)',
        '',
        JSON.stringify({ collectInstallments: true, addMembers: true, approvePayments: true, viewReports: true }),
      ]
    );

    // 1. Batch insert all members (1 query)
    const memberRowsToInsert = seed.loans.map((row) => [
      row.memberNo,
      cleanBijoyString(row.name),
      '',
      row.phone,
      '',
      '',
      cleanBijoyString(row.address),
      'ক্ষুদ্র ব্যবসা ও ব্যক্তিগত ঋণ',
      '',
      row.status === 'closed' ? 'completed' : 'active',
      row.issueDate,
      'pdf-import',
    ]);
    const insertedMembers = await pgBatchInsert<{ id: number; member_no: string }>(
      client,
      'members',
      [
        'member_no',
        'name',
        'father_or_husband',
        'phone',
        'email',
        'nid',
        'address',
        'occupation',
        'photo_url',
        'status',
        'joined_at',
        'created_by',
      ],
      memberRowsToInsert,
      'RETURNING id, member_no'
    );
    const memberIdByNo = new Map(insertedMembers.map((r) => [r.member_no, Number(r.id)]));

    // 2. Batch insert all loans (1 query)
    let firstActiveMemberId: number | null = null;
    let firstActiveLoanCode = '';
    let firstActivePhone = '';

    const loanRowsToInsert = seed.loans.map((row) => {
      const memberId = memberIdByNo.get(row.memberNo)!;
      const instCount = row.installments.length;
      const totalInst = row.status === 'closed' ? Math.max(1, instCount) : Math.max(12, instCount);
      const instAmount = Math.round(row.totalPayable / totalInst);
      const lastPaidDate = instCount > 0 ? row.installments[instCount - 1].date : row.issueDate;
      const nextDueDate = row.status === 'closed' ? lastPaidDate : addMonthsIso(lastPaidDate, 1);

      if (!firstActiveLoanCode && row.status === 'active' && row.hasRealPhone) {
        firstActiveMemberId = memberId;
        firstActiveLoanCode = row.loanCode;
        firstActivePhone = row.phone;
      }

      const cleanAddr = cleanBijoyString(row.address);
      return [
        memberId,
        row.loanCode,
        row.principal,
        20,
        row.totalPayable,
        instAmount,
        totalInst,
        instCount,
        row.totalPaid,
        'monthly',
        row.issueDate,
        nextDueDate,
        row.status,
        cleanAddr ? `${cleanAddr} এলাকার ঋণ হিসাব` : 'ক্ষুদ্রঋণ প্রকল্প',
        '',
        '',
        cleanBijoyString(row.notes || ''),
      ];
    });
    const insertedLoans = await pgBatchInsert<{ id: number; loan_code: string; member_id: number }>(
      client,
      'loans',
      [
        'member_id',
        'loan_code',
        'principal_amount',
        'interest_rate',
        'total_payable',
        'installment_amount',
        'total_installments',
        'paid_installments',
        'paid_amount',
        'frequency',
        'start_date',
        'next_due_date',
        'status',
        'purpose',
        'guarantor_name',
        'guarantor_phone',
        'notes',
      ],
      loanRowsToInsert,
      'RETURNING id, loan_code, member_id'
    );
    const loanByCode = new Map(
      insertedLoans.map((r) => [r.loan_code, { id: Number(r.id), memberId: Number(r.member_id) }])
    );

    // 3. Batch insert all installments (~3 queries)
    const installmentRowsToInsert: unknown[][] = [];
    for (const row of seed.loans) {
      const loanRef = loanByCode.get(row.loanCode);
      if (!loanRef) continue;
      const collectorMatch = /\((Faysal|Noman|Tajul|Ikbal|Mikail)\)/i.exec(row.name);
      const collectorName = collectorMatch ? collectorMatch[1] : 'সূর্যোদয় মাঠ কর্মকর্তা';
      for (let kIdx = 0; kIdx < row.installments.length; kIdx++) {
        const inst = row.installments[kIdx];
        const instNo = kIdx + 1;
        const receiptNo = `SRJ-${row.loanCode.replace('/', '')}-${String(instNo).padStart(2, '0')}`;
        installmentRowsToInsert.push([
          loanRef.id,
          loanRef.memberId,
          instNo,
          inst.amount,
          inst.date,
          'cash',
          '',
          collectorName,
          receiptNo,
          `${instNo} নং কিস্তি আদায় (পিডিএফ লেজার)`,
        ]);
      }
    }
    await pgBatchInsert(
      client,
      'installments',
      [
        'loan_id',
        'member_id',
        'installment_no',
        'amount',
        'paid_at',
        'payment_method',
        'trx_id',
        'collected_by',
        'receipt_no',
        'notes',
      ],
      installmentRowsToInsert,
      '',
      250
    );

    const firstActiveLoanRef = firstActiveLoanCode ? loanByCode.get(firstActiveLoanCode) : null;
    if (firstActiveMemberId && firstActiveLoanRef) {
      await client.query(
        `INSERT INTO payment_requests (member_id, loan_id, amount, method, sender_phone, trx_id, notes, status)
         VALUES ($1, $2, 4000, 'bkash', $3, 'BKS26112201', 'চলমান কিস্তির অনলাইন পেমেন্ট যাচাই অনুরোধ', 'pending')`,
        [firstActiveMemberId, firstActiveLoanRef.id, firstActivePhone]
      );
    }

    // 4. Batch insert founder users & investors (2 queries)
    const realizedProfitPool = seed.meta.completedProfitNote || 247500;
    const founderUserRows = seed.founders.map((f) => [
      null,
      f.username,
      '',
      null,
      f.fullName,
      'investor',
      '',
      '{"investorPortal":true}',
      1,
    ]);
    const insertedFounderUsers = await pgBatchInsert<{ id: number; username: string }>(
      client,
      'users',
      ['email', 'username', 'phone', 'password_hash', 'full_name', 'role', 'photo_url', 'permissions_json', 'is_active'],
      founderUserRows,
      'RETURNING id, username'
    );
    const founderUidByUsername = new Map(insertedFounderUsers.map((u) => [u.username, Number(u.id)]));

    const investorRows = seed.founders.map((f) => {
      const estProfit = Math.round((realizedProfitPool * f.sharePercent) / 100);
      return [
        founderUidByUsername.get(f.username) || null,
        f.code,
        f.fullName,
        f.fatherName,
        f.nid,
        f.username,
        '',
        '',
        '',
        f.initialCapital,
        f.monthlySavings,
        f.totalCapital,
        f.sharePercent,
        estProfit,
        0,
        '2025-01-01',
        'active',
      ];
    });
    const insertedInvestors = await pgBatchInsert<{ id: number; username: string }>(
      client,
      'investors',
      [
        'user_id',
        'investor_code',
        'full_name',
        'father_name',
        'nid',
        'username',
        'phone',
        'email',
        'photo_url',
        'initial_capital',
        'monthly_savings',
        'invested_amount',
        'share_percent',
        'total_profit_earned',
        'profit_withdrawn',
        'joined_at',
        'status',
      ],
      investorRows,
      'RETURNING id, username'
    );
    const investorIdMap: Record<string, number> = {};
    for (const f of seed.founders) {
      const matched = insertedInvestors.find((i) => i.username === f.username);
      if (matched) investorIdMap[f.key] = Number(matched.id);
    }

    // 5. Batch insert investor transactions (1 query)
    const invTxRows: unknown[][] = [];
    for (const f of seed.founders) {
      const invId = investorIdMap[f.key];
      if (!invId) continue;
      invTxRows.push([invId, 'deposit', f.initialCapital, 'প্রাথমিক এককালীন মূলধন (জানুয়ারি ২০২৫)', '2025-01-01', 'system']);
      const estProfit = Math.round((realizedProfitPool * f.sharePercent) / 100);
      if (estProfit > 0) {
        invTxRows.push([invId, 'profit', estProfit, 'সম্পন্ন ঋণের আনুপাতিক অর্জিত মুনাফা অংশ', '2026-11-22', 'system']);
      }
    }
    for (const sav of seed.founderMonthlySavings) {
      const txDate = parseShortMonthToIso(sav.month);
      for (const k of ['faysal', 'noman', 'tajul', 'ikbal', 'mikail'] as const) {
        const amt = sav[k];
        if (amt > 0 && investorIdMap[k]) {
          invTxRows.push([investorIdMap[k], 'savings', amt, `মাসিক সঞ্চয় (${sav.month})`, txDate, 'system']);
        }
      }
    }
    await pgBatchInsert(
      client,
      'investor_transactions',
      ['investor_id', 'tx_type', 'amount', 'note', 'tx_date', 'recorded_by'],
      invTxRows,
      '',
      250
    );

    // 6. Batch insert other_ledger & founder_monthly_savings (2-3 queries)
    const otherRowsToInsert = [
      ...seed.otherIncome.map((inc) => [
        'income',
        inc.serial,
        cleanBijoyString(inc.month),
        cleanBijoyString(inc.description),
        inc.amount,
      ]),
      ...seed.otherExpense.map((exp) => [
        'expense',
        exp.serial,
        cleanBijoyString(exp.month),
        cleanBijoyString(exp.description),
        exp.amount,
      ]),
    ];
    await pgBatchInsert(
      client,
      'other_ledger',
      ['entry_type', 'serial_no', 'entry_month', 'description', 'amount'],
      otherRowsToInsert,
      '',
      250
    );

    if (seed.founderMonthlySavings?.length) {
      const savRows = seed.founderMonthlySavings.map((row, idx) => [
        row.month,
        idx + 1,
        row.faysal,
        row.noman,
        row.tajul,
        row.ikbal,
        row.mikail,
      ]);
      await pgBatchInsert(
        client,
        'founder_monthly_savings',
        ['month_label', 'sort_order', 'faysal', 'noman', 'tajul', 'ikbal', 'mikail'],
        savRows,
        'ON CONFLICT(month_label) DO NOTHING'
      );
    }

    await client.query(
      `INSERT INTO audit_logs (actor_email, actor_name, actor_role, action, entity_type, entity_id, details)
       VALUES ($1, $2, 'superadmin', 'OFFICIAL_LEDGER_IMPORT', 'ledger', '21-NOV-2026-PDF', $3)`,
      [
        'burhanuddinrony@gmail.com',
        'বোরহান উদ্দিন রনি',
        'অফিশিয়াল পিডিএফ হিসাব (১৬১টি ঋণ ৳৬১,৯৫,০০০ বিতরণ, ৫ উদ্যোক্তার ৳১৩,৬১,০০০ পুঁজি ও অন্যান্য আয়-ব্যয়) ডাটাবেজে সম্পূর্ণ সংযুক্ত হয়েছে।',
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return false;
}

function ensureSqliteColumn(db: DatabaseSync, table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

function initSqliteSchemaAndSeed(): void {
  const db = getSqlite();
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE,
      username TEXT UNIQUE,
      phone TEXT,
      password_hash TEXT,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'viewer',
      photo_url TEXT DEFAULT '',
      permissions_json TEXT DEFAULT '{}',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_no TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      father_or_husband TEXT DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT DEFAULT '',
      nid TEXT DEFAULT '',
      address TEXT DEFAULT '',
      occupation TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      joined_at TEXT NOT NULL,
      created_by TEXT DEFAULT 'system'
    );

    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      loan_code TEXT UNIQUE NOT NULL,
      principal_amount REAL NOT NULL,
      interest_rate REAL NOT NULL DEFAULT 20,
      total_payable REAL NOT NULL,
      installment_amount REAL NOT NULL,
      total_installments INTEGER NOT NULL,
      paid_installments INTEGER NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      frequency TEXT NOT NULL DEFAULT 'monthly',
      start_date TEXT NOT NULL,
      next_due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      purpose TEXT DEFAULT '',
      guarantor_name TEXT DEFAULT '',
      guarantor_phone TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS installments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      member_id INTEGER NOT NULL,
      installment_no INTEGER NOT NULL,
      amount REAL NOT NULL,
      paid_at TEXT NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cash',
      trx_id TEXT DEFAULT '',
      collected_by TEXT NOT NULL,
      receipt_no TEXT UNIQUE NOT NULL,
      notes TEXT DEFAULT '',
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payment_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      loan_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      method TEXT NOT NULL,
      sender_phone TEXT NOT NULL,
      trx_id TEXT NOT NULL,
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      reviewed_by TEXT DEFAULT '',
      reviewed_at TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE,
      FOREIGN KEY (loan_id) REFERENCES loans(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS investors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      investor_code TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      father_name TEXT DEFAULT '',
      nid TEXT DEFAULT '',
      username TEXT UNIQUE NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
      initial_capital REAL NOT NULL DEFAULT 0,
      monthly_savings REAL NOT NULL DEFAULT 0,
      invested_amount REAL NOT NULL DEFAULT 0,
      share_percent REAL NOT NULL DEFAULT 0,
      total_profit_earned REAL NOT NULL DEFAULT 0,
      profit_withdrawn REAL NOT NULL DEFAULT 0,
      joined_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS investor_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      investor_id INTEGER NOT NULL,
      tx_type TEXT NOT NULL,
      amount REAL NOT NULL,
      note TEXT DEFAULT '',
      tx_date TEXT NOT NULL,
      recorded_by TEXT NOT NULL,
      FOREIGN KEY (investor_id) REFERENCES investors(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS other_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      entry_type TEXT NOT NULL,
      serial_no INTEGER NOT NULL DEFAULT 0,
      entry_month TEXT DEFAULT '',
      description TEXT NOT NULL,
      amount REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_email TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT DEFAULT '',
      details TEXT NOT NULL,
      before_json TEXT DEFAULT '',
      after_json TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER,
      channel TEXT NOT NULL DEFAULT 'whatsapp',
      recipient_phone TEXT NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS founder_monthly_savings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_label TEXT UNIQUE NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      faysal REAL NOT NULL DEFAULT 0,
      noman REAL NOT NULL DEFAULT 0,
      tajul REAL NOT NULL DEFAULT 0,
      ikbal REAL NOT NULL DEFAULT 0,
      mikail REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_by TEXT DEFAULT 'system',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const existingSqliteSite = db
    .prepare("SELECT key, updated_by FROM site_settings WHERE key = 'site_content'")
    .get() as { key: string; updated_by?: string } | undefined;
  if (!existingSqliteSite) {
    db.prepare(`INSERT INTO site_settings (key, value_json, updated_by) VALUES ('site_content', ?, 'system')`).run(
      JSON.stringify(DEFAULT_SITE_CONTENT)
    );
  } else if (existingSqliteSite.updated_by === 'system') {
    db.prepare(
      `UPDATE site_settings SET value_json = ?, updated_at = datetime('now') WHERE key = 'site_content' AND updated_by = 'system'`
    ).run(JSON.stringify(DEFAULT_SITE_CONTENT));
  }

  ensureSqliteColumn(db, 'loans', 'notes', "TEXT DEFAULT ''");
  ensureSqliteColumn(db, 'investors', 'father_name', "TEXT DEFAULT ''");
  ensureSqliteColumn(db, 'investors', 'nid', "TEXT DEFAULT ''");
  ensureSqliteColumn(db, 'investors', 'initial_capital', 'REAL NOT NULL DEFAULT 0');
  ensureSqliteColumn(db, 'investors', 'monthly_savings', 'REAL NOT NULL DEFAULT 0');

  const defaultSuperPass = hashPassword(process.env.ADMIN_PASSCODE?.trim() || 'Surjodoy#Admin99');
  const existingSuper = db
    .prepare('SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER(?)')
    .get('burhanuddinrony@gmail.com') as { id: number; password_hash: string | null } | undefined;

  if (!existingSuper) {
    db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (?, ?, ?, ?, ?, 'superadmin', ?, ?, 1)
    `).run(
      'burhanuddinrony@gmail.com',
      'burhanuddinrony',
      '01700000000',
      defaultSuperPass,
      'বোরহান উদ্দিন রনি',
      '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      JSON.stringify({ all: true, sqlConsole: true, manageRoles: true, approvePayments: true, editLoans: true, exportReports: true })
    );
  } else if (!existingSuper.password_hash) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(defaultSuperPass, existingSuper.id);
  }

  const defaultRommanPass = hashPassword(process.env.DEFAULT_ADMIN_PASSCODE?.trim() || 'Surjodoy@2026');
  const existingRomman = db
    .prepare('SELECT id, password_hash FROM users WHERE LOWER(email) = LOWER(?)')
    .get('rommankhan94@gmail.com') as { id: number; password_hash: string | null } | undefined;

  if (!existingRomman) {
    db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (?, ?, ?, ?, ?, 'admin', ?, ?, 1)
    `).run(
      'rommankhan94@gmail.com',
      'rommankhan94',
      '01710000094',
      defaultRommanPass,
      'রোমান খান',
      '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      JSON.stringify({ collectInstallments: true, addMembers: true, approvePayments: true, viewReports: true, manageUsers: true, cms: true })
    );
  } else if (!existingRomman.password_hash) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(defaultRommanPass, existingRomman.id);
  }

  const hasRealPdfLoan = db.prepare("SELECT id FROM loans WHERE loan_code = 'J1/25'").get();
  const hasOtherLedger = (db.prepare('SELECT COUNT(*) as cnt FROM other_ledger').get() as { cnt: number }).cnt > 0;
  if (hasRealPdfLoan && hasOtherLedger) return;

  const seed = loadPdfSeed();
  if (!seed) return;

  db.exec('BEGIN IMMEDIATE;');
  try {
    db.exec(`
      DELETE FROM installments;
      DELETE FROM payment_requests;
      DELETE FROM loans;
      DELETE FROM members;
      DELETE FROM investor_transactions;
      DELETE FROM investors;
      DELETE FROM other_ledger;
      DELETE FROM users WHERE LOWER(COALESCE(email, '')) NOT IN ('burhanuddinrony@gmail.com', 'rommankhan94@gmail.com');
    `);

    db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (?, ?, ?, NULL, ?, 'admin', ?, ?, 1)
    `).run(
      'faysal.admin@surjodoy.org',
      'faysal_admin',
      '01710000001',
      'মোঃ ফয়সাল (উদ্যোক্তা ও এডমিন)',
      '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      JSON.stringify({ collectInstallments: true, addMembers: true, approvePayments: true, viewReports: true })
    );

    const insertMember = db.prepare(`
      INSERT INTO members (member_no, name, father_or_husband, phone, email, nid, address, occupation, photo_url, status, joined_at, created_by)
      VALUES (?, ?, '', ?, '', '', ?, ?, ?, ?, ?, 'pdf-import')
    `);

    const insertLoan = db.prepare(`
      INSERT INTO loans (
        member_id, loan_code, principal_amount, interest_rate, total_payable,
        installment_amount, total_installments, paid_installments, paid_amount,
        frequency, start_date, next_due_date, status, purpose, guarantor_name, guarantor_phone, notes
      ) VALUES (?, ?, ?, 20, ?, ?, ?, ?, ?, 'monthly', ?, ?, ?, ?, '', '', ?)
    `);

    const insertInstallment = db.prepare(`
      INSERT INTO installments (loan_id, member_id, installment_no, amount, paid_at, payment_method, trx_id, collected_by, receipt_no, notes)
      VALUES (?, ?, ?, ?, ?, 'cash', '', ?, ?, ?)
    `);

    let firstActiveMemberId: number | null = null;
    let firstActiveLoanId: number | null = null;
    let firstActivePhone = '';

    for (const row of seed.loans) {
      const collectorMatch = /\((Faysal|Noman|Tajul|Ikbal|Mikail)\)/i.exec(row.name);
      const collectorName = collectorMatch ? collectorMatch[1] : 'সূর্যোদয় মাঠ কর্মকর্তা';
      const photoUrl = '';

      const mRes = insertMember.run(
        row.memberNo,
        row.name,
        row.phone,
        row.address,
        'ক্ষুদ্র ব্যবসা ও ব্যক্তিগত ঋণ',
        photoUrl,
        row.status === 'closed' ? 'completed' : 'active',
        row.issueDate
      );
      const memberId = Number(mRes.lastInsertRowid);

      const instCount = row.installments.length;
      const totalInst = row.status === 'closed' ? Math.max(1, instCount) : Math.max(10, instCount);
      const instAmount = Math.round(row.totalPayable / totalInst);
      const lastPaidDate = instCount > 0 ? row.installments[instCount - 1].date : row.issueDate;
      const nextDueDate = row.status === 'closed' ? lastPaidDate : addMonthsIso(lastPaidDate, 1);

      const lRes = insertLoan.run(
        memberId,
        row.loanCode,
        row.principal,
        row.totalPayable,
        instAmount,
        totalInst,
        instCount,
        row.totalPaid,
        row.issueDate,
        nextDueDate,
        row.status,
        row.address ? `${row.address} এলাকার ঋণ হিসাব` : 'ক্ষুদ্রঋণ প্রকল্প',
        row.notes || ''
      );
      const loanId = Number(lRes.lastInsertRowid);

      if (!firstActiveLoanId && row.status === 'active' && row.hasRealPhone) {
        firstActiveMemberId = memberId;
        firstActiveLoanId = loanId;
        firstActivePhone = row.phone;
      }

      row.installments.forEach((inst, kIdx) => {
        const instNo = kIdx + 1;
        const receiptNo = `SRJ-${row.loanCode.replace('/', '')}-${String(instNo).padStart(2, '0')}`;
        insertInstallment.run(
          loanId,
          memberId,
          instNo,
          inst.amount,
          inst.date,
          collectorName,
          receiptNo,
          `${instNo} নং কিস্তি আদায় (পিডিএফ লেজার)`
        );
      });
    }

    if (firstActiveMemberId && firstActiveLoanId) {
      db.prepare(`
        INSERT INTO payment_requests (member_id, loan_id, amount, method, sender_phone, trx_id, notes, status)
        VALUES (?, ?, 4000, 'bkash', ?, 'BKS26112201', 'চলমান কিস্তির অনলাইন পেমেন্ট যাচাই অনুরোধ', 'pending')
      `).run(firstActiveMemberId, firstActiveLoanId, firstActivePhone);
    }

    const insertInvUser = db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (NULL, ?, '', NULL, ?, 'investor', ?, '{"investorPortal":true}', 1)
    `);
    const insertInvestor = db.prepare(`
      INSERT INTO investors (
        user_id, investor_code, full_name, father_name, nid, username, phone, email, photo_url,
        initial_capital, monthly_savings, invested_amount, share_percent, total_profit_earned, profit_withdrawn, joined_at, status
      ) VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, 0, '2025-01-01', 'active')
    `);
    const insertInvTx = db.prepare(`
      INSERT INTO investor_transactions (investor_id, tx_type, amount, note, tx_date, recorded_by)
      VALUES (?, ?, ?, ?, ?, 'system')
    `);

    const realizedProfitPool = seed.meta.completedProfitNote || 247500;
    const investorIdMap: Record<string, number> = {};

    seed.founders.forEach((f) => {
      const photo = '';
      const uRes = insertInvUser.run(f.username, f.fullName, photo);
      const userId = Number(uRes.lastInsertRowid);
      const estProfit = Math.round((realizedProfitPool * f.sharePercent) / 100);

      const iRes = insertInvestor.run(
        userId,
        f.code,
        f.fullName,
        f.fatherName,
        f.nid,
        f.username,
        photo,
        f.initialCapital,
        f.monthlySavings,
        f.totalCapital,
        f.sharePercent,
        estProfit
      );
      const invId = Number(iRes.lastInsertRowid);
      investorIdMap[f.key] = invId;

      insertInvTx.run(invId, 'deposit', f.initialCapital, 'প্রাথমিক এককালীন মূলধন (জানুয়ারি ২০২৫)', '2025-01-01');
      if (estProfit > 0) {
        insertInvTx.run(invId, 'profit', estProfit, 'সম্পন্ন ঋণের আনুপাতিক অর্জিত মুনাফা অংশ', '2026-11-22');
      }
    });

    for (const sav of seed.founderMonthlySavings) {
      const txDate = parseShortMonthToIso(sav.month);
      (['faysal', 'noman', 'tajul', 'ikbal', 'mikail'] as const).forEach((k) => {
        const amt = sav[k];
        if (amt > 0 && investorIdMap[k]) {
          insertInvTx.run(investorIdMap[k], 'deposit', amt, `মাসিক সঞ্চয় (${sav.month})`, txDate);
        }
      });
    }

    const insertOther = db.prepare(`
      INSERT INTO other_ledger (entry_type, serial_no, entry_month, description, amount)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const inc of seed.otherIncome) {
      insertOther.run('income', inc.serial, inc.month, inc.description, inc.amount);
    }
    for (const exp of seed.otherExpense) {
      insertOther.run('expense', exp.serial, exp.month, exp.description, exp.amount);
    }

    db.prepare(`
      INSERT INTO audit_logs (actor_email, actor_name, actor_role, action, entity_type, entity_id, details)
      VALUES (?, ?, 'superadmin', 'OFFICIAL_LEDGER_IMPORT', 'ledger', '21-NOV-2026-PDF', ?)
    `).run(
      'burhanuddinrony@gmail.com',
      'বোরহান উদ্দিন রনি',
      'অফিশিয়াল পিডিএফ হিসাব (১৬১টি ঋণ ৳৬১,৯৫,০০০ বিতরণ, ৫ উদ্যোক্তার ৳১৩,৬১,০০০ পুঁজি ও অন্যান্য আয়-ব্যয়) ডাটাবেজে সম্পূর্ণ সংযুক্ত হয়েছে।'
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function cleanBijoyString(str: string): string {
  if (!str) return str;
  return str
    .replace(/Rvbyqvwi/g, 'জানুয়ারি')
    .replace(/Rvby\s*26/g, 'জানু ২৬')
    .replace(/\bRyb\b/g, 'জুন')
    .replace(/\bRyjvB\b/g, 'জুলাই')
    .replace(/Avey\s+mvC`/g, 'আবু সাঈদ')
    .replace(/\bAvey\b/g, 'আবু')
    .replace(/AvjAvwgb/g, 'আলআমিন')
    .replace(/Avwgi/g, 'আমির')
    .replace(/\bkwid\b/g, 'শরিফ')
    .replace(/kvn\s+Rvjvj/g, 'শাহ জালাল')
    .replace(/370\s+Kwc\s+eB/g, '৩৭০ কপি বই')
    .replace(/আব্দুর inমাb/g, 'আব্দুর রহমান')
    .replace(/KvPucyi/g, 'কাঁচপুর')
    .replace(/KvPcyi/g, 'কাঁচপুর')
    .replace(/^3 টি খাতা বাবদ/g, '৩ টি খাতা বাবদ')
    .replace(/^02 টি খাতা/g, '০২ টি খাতা');
}

async function runIdempotentDataRepairs(): Promise<void> {
  // 1. Seed founder_monthly_savings table if empty
  const savCntRow = await dbGet<{ c: string | number }>('SELECT COUNT(*) as c FROM founder_monthly_savings');
  if (Number(savCntRow?.c || 0) === 0) {
    const seed = loadPdfSeed();
    if (seed?.founderMonthlySavings?.length) {
      for (let idx = 0; idx < seed.founderMonthlySavings.length; idx++) {
        const row = seed.founderMonthlySavings[idx];
        await dbRun(
          `INSERT INTO founder_monthly_savings (month_label, sort_order, faysal, noman, tajul, ikbal, mikail)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(month_label) DO NOTHING`,
          [row.month, idx + 1, row.faysal, row.noman, row.tajul, row.ikbal, row.mikail]
        );
      }
    }
  }

  // 2. Clear legacy stock placeholder portraits on members, investors, and non-admin users in 3 queries
  await dbRun(
    `UPDATE members SET photo_url = ''
     WHERE photo_url IN (
       '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
       '/src/assets/images/member_portrait_female_1_1795846316583.jpg',
       '/src/assets/images/investor_portrait_male_1_1795846315893.jpg'
     )`
  );
  await dbRun(
    `UPDATE investors SET photo_url = ''
     WHERE photo_url IN (
       '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
       '/src/assets/images/member_portrait_female_1_1795846316583.jpg',
       '/src/assets/images/investor_portrait_male_1_1795846315893.jpg'
     )`
  );
  await dbRun(
    `UPDATE users SET photo_url = ''
     WHERE role IN ('member', 'investor') AND photo_url IN (
       '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
       '/src/assets/images/member_portrait_female_1_1795846316583.jpg',
       '/src/assets/images/investor_portrait_male_1_1795846315893.jpg'
     )`
  );

  // 3. Repair any Bijoy-corrupted strings in existing other_ledger, members, and loans tables
  const otherRows = await dbAll<{ id: number; entry_month: string; description: string }>(
    'SELECT id, entry_month, description FROM other_ledger'
  );
  for (const r of otherRows) {
    const fixedMonth = cleanBijoyString(r.entry_month || '');
    const fixedDesc = cleanBijoyString(r.description || '');
    if (fixedMonth !== (r.entry_month || '') || fixedDesc !== (r.description || '')) {
      await dbRun('UPDATE other_ledger SET entry_month = ?, description = ? WHERE id = ?', [
        fixedMonth,
        fixedDesc,
        r.id,
      ]);
    }
  }

  const memberRows = await dbAll<{ id: number; name: string; address: string }>('SELECT id, name, address FROM members');
  for (const m of memberRows) {
    const fixedName = cleanBijoyString(m.name || '');
    const fixedAddr = cleanBijoyString(m.address || '');
    if (fixedName !== (m.name || '') || fixedAddr !== (m.address || '')) {
      await dbRun('UPDATE members SET name = ?, address = ? WHERE id = ?', [fixedName, fixedAddr, m.id]);
    }
  }

  const loanRows = await dbAll<{ id: number; purpose: string; notes: string }>('SELECT id, purpose, notes FROM loans');
  for (const l of loanRows) {
    const fixedPurpose = cleanBijoyString(l.purpose || '');
    const fixedNotes = cleanBijoyString(l.notes || '');
    if (fixedPurpose !== (l.purpose || '') || fixedNotes !== (l.notes || '')) {
      await dbRun('UPDATE loans SET purpose = ?, notes = ? WHERE id = ?', [fixedPurpose, fixedNotes, l.id]);
    }
  }

  // 4. Update legacy postal code 1410 -> 1400 in saved site_content & ensure new contact fields exist
  const siteRow = await dbGet<{ value_json: string }>("SELECT value_json FROM site_settings WHERE key = 'site_content'");
  if (siteRow?.value_json) {
    try {
      const parsed = JSON.parse(siteRow.value_json);
      let changed = false;
      if (parsed.contact?.address && (parsed.contact.address.includes('১৪১০') || parsed.contact.address.includes('1410'))) {
        parsed.contact.address = parsed.contact.address.replace(/১৪১০/g, '১৪০০').replace(/1410/g, '1400');
        changed = true;
      }
      if (!parsed.contact?.banglaQrMerchant) {
        parsed.contact = { ...DEFAULT_SITE_CONTENT.contact, ...(parsed.contact || {}) };
        changed = true;
      }
      if (changed) {
        await dbRun("UPDATE site_settings SET value_json = ? WHERE key = 'site_content'", [JSON.stringify(parsed)]);
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  // 5. Mark bootstrap version complete so cold starts skip repairs in < 50ms
  await dbRun(
    `INSERT INTO site_settings (key, value_json, updated_by)
     VALUES ('bootstrap_version', ?, 'system')
     ON CONFLICT(key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = CURRENT_TIMESTAMP`,
    [BOOTSTRAP_VERSION]
  );
}

export async function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      if (IS_POSTGRES) {
        const fastReady = await initPostgresSchemaAndSeed();
        if (!fastReady) {
          await runIdempotentDataRepairs();
        }
      } else {
        initSqliteSchemaAndSeed();
        await runIdempotentDataRepairs();
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function logAudit(params: {
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  beforeObj?: unknown;
  afterObj?: unknown;
}): Promise<void> {
  await dbRun(
    `INSERT INTO audit_logs (actor_email, actor_name, actor_role, action, entity_type, entity_id, details, before_json, after_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.actorEmail,
      params.actorName,
      params.actorRole,
      params.action,
      params.entityType,
      params.entityId,
      params.details,
      params.beforeObj ? JSON.stringify(params.beforeObj) : '',
      params.afterObj ? JSON.stringify(params.afterObj) : '',
    ]
  );
}
