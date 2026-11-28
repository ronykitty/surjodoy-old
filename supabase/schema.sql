-- সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প (SUNRISE MICROCREDIT PROGRAM)
-- Supabase / PostgreSQL Schema (public)
-- নোট: Vercel-এ POSTGRES_URL অথবা DATABASE_URL যুক্ত করলে সার্ভার নিজে থেকেই এই টেবিল ও ১৬১টি ঋণের ডেটা তৈরি করে নেবে।
-- চাইলে Supabase SQL Editor-এও সরাসরি এই স্ক্রিপ্ট রান করা যাবে।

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
