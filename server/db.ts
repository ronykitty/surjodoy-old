import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'surjodoy.db');
export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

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

function ensureColumn(table: string, column: string, definition: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function initDatabase(): void {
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
  `);

  // Safe schema evolution for pre-existing DB files
  ensureColumn('loans', 'notes', "TEXT DEFAULT ''");
  ensureColumn('investors', 'father_name', "TEXT DEFAULT ''");
  ensureColumn('investors', 'nid', "TEXT DEFAULT ''");
  ensureColumn('investors', 'initial_capital', 'REAL NOT NULL DEFAULT 0');
  ensureColumn('investors', 'monthly_savings', 'REAL NOT NULL DEFAULT 0');

  seedOrMigrateOfficialPdfLedger();
}

function seedOrMigrateOfficialPdfLedger(): void {
  // Always ensure Superadmin account exists (and preserve any claimed password_hash)
  const existingSuper = db
    .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?)')
    .get('burhanuddinrony@gmail.com') as { id: number } | undefined;

  if (!existingSuper) {
    db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (?, ?, ?, NULL, ?, 'superadmin', ?, ?, 1)
    `).run(
      'burhanuddinrony@gmail.com',
      'burhanuddinrony',
      '01700000000',
      'বোরহান উদ্দিন রনি (সুপার এডমিন)',
      '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      JSON.stringify({ all: true, sqlConsole: true, manageRoles: true, approvePayments: true, editLoans: true, exportReports: true })
    );
  }

  // Check if official PDF ledger (loan J1/25) is already seeded
  const hasRealPdfLoan = db.prepare("SELECT id FROM loans WHERE loan_code = 'J1/25'").get();
  const hasOtherLedger = (db.prepare('SELECT COUNT(*) as cnt FROM other_ledger').get() as { cnt: number }).cnt > 0;
  if (hasRealPdfLoan && hasOtherLedger) {
    return;
  }

  const seedPath = path.resolve(process.cwd(), 'server', 'pdf-seed.json');
  if (!fs.existsSync(seedPath)) {
    return;
  }

  const seed = JSON.parse(fs.readFileSync(seedPath, 'utf8')) as PdfSeedPayload;

  db.exec('BEGIN IMMEDIATE;');
  try {
    // Clear previous placeholder seed data while keeping superadmin credentials intact
    db.exec(`
      DELETE FROM installments;
      DELETE FROM payment_requests;
      DELETE FROM loans;
      DELETE FROM members;
      DELETE FROM investor_transactions;
      DELETE FROM investors;
      DELETE FROM other_ledger;
      DELETE FROM users WHERE LOWER(COALESCE(email, '')) != 'burhanuddinrony@gmail.com';
    `);

    const insertStaffUser = db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (?, ?, ?, NULL, ?, ?, ?, ?, 1)
    `);

    // Add default staff/field officer profiles aligned with the PDF's field collectors
    insertStaffUser.run(
      'faysal.admin@surjodoy.org',
      'faysal_admin',
      '01710000001',
      'মোঃ ফয়সাল (উদ্যোক্তা ও এডমিন)',
      'admin',
      '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      JSON.stringify({ collectInstallments: true, addMembers: true, approvePayments: true, viewReports: true })
    );

    const insertMember = db.prepare(`
      INSERT INTO members (member_no, name, father_or_husband, phone, email, nid, address, occupation, photo_url, status, joined_at, created_by)
      VALUES (?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, 'pdf-import')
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
      const photoUrl =
        /বেগম|আক্তার|খাতুন|মরিয়ম|সাহেরা|শিরিনা|সেলিনা|খাদিজা|তাছলিমা|কুলসুম|রেহেনা/.test(row.name)
          ? '/src/assets/images/member_portrait_female_1_1795846316583.jpg'
          : '/src/assets/images/member_portrait_male_1_1795846315826.jpg';

      const memberStatus = row.status === 'closed' ? 'completed' : 'active';
      const mRes = insertMember.run(
        row.memberNo,
        row.name,
        '',
        row.phone,
        row.address,
        'ক্ষুদ্র ব্যবসা ও ব্যক্তিগত ঋণ',
        photoUrl,
        memberStatus,
        row.issueDate,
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

    // Seed one sample pending online payment request linked to a real active borrower
    if (firstActiveMemberId && firstActiveLoanId) {
      db.prepare(`
        INSERT INTO payment_requests (member_id, loan_id, amount, method, sender_phone, trx_id, notes, status)
        VALUES (?, ?, 4000, 'bkash', ?, 'BKS26112201', 'চলমান কিস্তির অনলাইন পেমেন্ট যাচাই অনুরোধ', 'pending')
      `).run(firstActiveMemberId, firstActiveLoanId, firstActivePhone);
    }

    // Seed the 5 official Founders / Investors + 22 months of savings (৳11,50,000 + ৳2,11,000 = ৳13,61,000)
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

    // Estimated proportional share from completed-loan realized profit note (৳2,47,500)
    const realizedProfitPool = seed.meta.completedProfitNote || 247500;
    const investorIdMap: Record<string, number> = {};

    seed.founders.forEach((f, idx) => {
      const photo =
        idx % 2 === 0
          ? '/src/assets/images/investor_portrait_male_1_1795846315893.jpg'
          : '/src/assets/images/member_portrait_male_1_1795846315826.jpg';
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

    // Seed Other Income (137 rows, ৳40,500) & Other Expense (143 rows, ৳41,550)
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
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      'burhanuddinrony@gmail.com',
      'বোরহান উদ্দিন রনি',
      'superadmin',
      'OFFICIAL_LEDGER_IMPORT',
      'ledger',
      '21-NOV-2026-PDF',
      `অফিশিয়াল পিডিএফ হিসাব (১৬১টি ঋণ ৳৬১,৯৫,০০০ বিতরণ, ৫ উদ্যোক্তার ৳১৩,৬১,০০০ পুঁজি ও অন্যান্য আয়-ব্যয়) ডাটাবেজে সম্পূর্ণ সংযুক্ত হয়েছে।`
    );

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function logAudit(params: {
  actorEmail: string;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  beforeObj?: unknown;
  afterObj?: unknown;
}): void {
  db.prepare(`
    INSERT INTO audit_logs (actor_email, actor_name, actor_role, action, entity_type, entity_id, details, before_json, after_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.actorEmail,
    params.actorName,
    params.actorRole,
    params.action,
    params.entityType,
    params.entityId,
    params.details,
    params.beforeObj ? JSON.stringify(params.beforeObj) : '',
    params.afterObj ? JSON.stringify(params.afterObj) : ''
  );
}
