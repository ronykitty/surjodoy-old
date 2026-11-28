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
      interest_rate REAL NOT NULL DEFAULT 12,
      total_payable REAL NOT NULL,
      installment_amount REAL NOT NULL,
      total_installments INTEGER NOT NULL,
      paid_installments INTEGER NOT NULL DEFAULT 0,
      paid_amount REAL NOT NULL DEFAULT 0,
      frequency TEXT NOT NULL DEFAULT 'weekly',
      start_date TEXT NOT NULL,
      next_due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      purpose TEXT DEFAULT '',
      guarantor_name TEXT DEFAULT '',
      guarantor_phone TEXT DEFAULT '',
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
      username TEXT UNIQUE NOT NULL,
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      photo_url TEXT DEFAULT '',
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

  seedInitialData();
}

function seedInitialData(): void {
  const existingUsers = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number };
  if (existingUsers.cnt === 0) {
    // Superadmin account: password_hash stays NULL until claimed in UI or overridden by ADMIN_PASSCODE env var
    db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      'burhanuddinrony@gmail.com',
      'burhanuddinrony',
      '01700000000',
      null,
      'বোরহান উদ্দিন রনি (সুপার এডমিন)',
      'superadmin',
      '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      JSON.stringify({ all: true, sqlConsole: true, manageRoles: true, approvePayments: true, editLoans: true, exportReports: true })
    );

    db.prepare(`
      INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(
      'staff.mahmud@surjodoy.org',
      'mahmud_staff',
      '01712345678',
      null,
      'মাহমুদুল হাসান (মাঠ কর্মকর্তা)',
      'staff',
      '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
      JSON.stringify({ collectInstallments: true, addMembers: true, viewReports: true })
    );
  }

  const existingMembers = db.prepare('SELECT COUNT(*) as cnt FROM members').get() as { cnt: number };
  if (existingMembers.cnt > 0) return;

  const membersSeed = [
    {
      member_no: 'SRJ-1001',
      name: 'রাহেলা বেগম',
      father_or_husband: 'মোঃ করিম মিয়া',
      phone: '01711000101',
      email: 'rahela@example.com',
      nid: '1988269123451',
      address: 'মিরপুর-১০, ঢাকা-১২১৬',
      occupation: 'দর্জি ও বুটিক ব্যবসা',
      photo_url: '/src/assets/images/member_portrait_female_1_1795846316583.jpg',
      status: 'active',
      joined_at: '2023-03-15',
    },
    {
      member_no: 'SRJ-1002',
      name: 'মোঃ শফিকুল ইসলাম',
      father_or_husband: 'আব্দুল জব্বার',
      phone: '01819000102',
      email: '',
      nid: '1985269123452',
      address: 'সাভার বাজার রোড, ঢাকা',
      occupation: 'মুদি ও স্টেশনারি দোকান',
      photo_url: '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
      status: 'active',
      joined_at: '2023-07-10',
    },
    {
      member_no: 'SRJ-1003',
      name: 'নাসরিন আক্তার',
      father_or_husband: 'মোঃ রফিকুল ইসলাম',
      phone: '01911000103',
      email: '',
      nid: '1991269123453',
      address: 'উত্তরা সেক্টর-৭, ঢাকা',
      occupation: 'হাঁস-মুরগি খামার',
      photo_url: '/src/assets/images/investor_portrait_female_1_1795846317111.jpg',
      status: 'overdue',
      joined_at: '2024-01-20',
    },
    {
      member_no: 'SRJ-1004',
      name: 'কামাল উদ্দিন',
      father_or_husband: 'মৃত সোলায়মান',
      phone: '01611000104',
      email: '',
      nid: '1982269123454',
      address: 'টঙ্গী স্টেশন রোড, গাজীপুর',
      occupation: 'ব্যাটারিচালিত অটো গ্যারেজ',
      photo_url: '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      status: 'completed',
      joined_at: '2022-11-05',
    },
    {
      member_no: 'SRJ-1005',
      name: 'সাবিনা ইয়াসমিন',
      father_or_husband: 'মোঃ জাহাঙ্গীর আলম',
      phone: '01755000105',
      email: '',
      nid: '1993269123455',
      address: 'জয়দেবপুর, গাজীপুর',
      occupation: 'কাপড়ের দোকান',
      photo_url: '/src/assets/images/member_portrait_female_1_1795846316583.jpg',
      status: 'active',
      joined_at: '2024-08-12',
    },
    {
      member_no: 'SRJ-1006',
      name: 'আব্দুর রহমান',
      father_or_husband: 'মোঃ ইসমাইল হোসেন',
      phone: '01788000106',
      email: '',
      nid: '1987269123456',
      address: 'কেরানীগঞ্জ, ঢাকা',
      occupation: 'সবজি ও ফল পাইকারি ব্যবসা',
      photo_url: '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
      status: 'active',
      joined_at: '2025-02-01',
    },
  ];

  const insertMember = db.prepare(`
    INSERT INTO members (member_no, name, father_or_husband, phone, email, nid, address, occupation, photo_url, status, joined_at, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'system')
  `);

  const memberIds: number[] = [];
  for (const m of membersSeed) {
    const res = insertMember.run(
      m.member_no,
      m.name,
      m.father_or_husband,
      m.phone,
      m.email,
      m.nid,
      m.address,
      m.occupation,
      m.photo_url,
      m.status,
      m.joined_at
    );
    memberIds.push(Number(res.lastInsertRowid));
  }

  const loansSeed = [
    {
      member_idx: 0,
      loan_code: 'LN-2026-001',
      principal: 50000,
      rate: 12,
      total_payable: 56000,
      installment_amount: 1400,
      total_installments: 40,
      paid_installments: 26,
      paid_amount: 36400,
      frequency: 'weekly',
      start_date: '2026-05-15',
      next_due_date: '2026-11-30',
      status: 'active',
      purpose: 'সেলাই মেশিন ও কাপড় ক্রয়',
      guarantor_name: 'হাজেরা খাতুন',
      guarantor_phone: '01711998877',
    },
    {
      member_idx: 1,
      loan_code: 'LN-2026-002',
      principal: 80000,
      rate: 10,
      total_payable: 88000,
      installment_amount: 2200,
      total_installments: 40,
      paid_installments: 32,
      paid_amount: 70400,
      frequency: 'weekly',
      start_date: '2026-04-02',
      next_due_date: '2026-12-01',
      status: 'active',
      purpose: 'মুদি দোকানের মালামাল বৃদ্ধি',
      guarantor_name: 'মোঃ সাইফুল ইসলাম',
      guarantor_phone: '01811223344',
    },
    {
      member_idx: 2,
      loan_code: 'LN-2026-003',
      principal: 40000,
      rate: 12,
      total_payable: 44800,
      installment_amount: 1120,
      total_installments: 40,
      paid_installments: 14,
      paid_amount: 15680,
      frequency: 'weekly',
      start_date: '2026-07-01',
      next_due_date: '2026-11-15',
      status: 'overdue',
      purpose: 'পোল্ট্রি খাদ্য ও বাচ্চা ক্রয়',
      guarantor_name: 'জসিম উদ্দিন',
      guarantor_phone: '01911223355',
    },
    {
      member_idx: 3,
      loan_code: 'LN-2025-018',
      principal: 60000,
      rate: 10,
      total_payable: 66000,
      installment_amount: 5500,
      total_installments: 12,
      paid_installments: 12,
      paid_amount: 66000,
      frequency: 'monthly',
      start_date: '2025-10-01',
      next_due_date: '2026-10-01',
      status: 'closed',
      purpose: 'গ্যারেজের যন্ত্রপাতি',
      guarantor_name: 'আনোয়ার হোসেন',
      guarantor_phone: '01611445566',
    },
    {
      member_idx: 4,
      loan_code: 'LN-2026-004',
      principal: 100000,
      rate: 12,
      total_payable: 112000,
      installment_amount: 4667,
      total_installments: 24,
      paid_installments: 10,
      paid_amount: 46670,
      frequency: 'monthly',
      start_date: '2026-01-10',
      next_due_date: '2026-12-10',
      status: 'active',
      purpose: 'রেডিমেড গার্মেন্টস ব্যবসা',
      guarantor_name: 'ফারুক আহমেদ',
      guarantor_phone: '01755889900',
    },
    {
      member_idx: 5,
      loan_code: 'LN-2026-005',
      principal: 30000,
      rate: 10,
      total_payable: 33000,
      installment_amount: 1100,
      total_installments: 30,
      paid_installments: 18,
      paid_amount: 19800,
      frequency: 'weekly',
      start_date: '2026-06-20',
      next_due_date: '2026-11-29',
      status: 'active',
      purpose: 'পাইকারি সবজি মূলধন',
      guarantor_name: 'হাসান আলী',
      guarantor_phone: '01788332211',
    },
  ];

  const insertLoan = db.prepare(`
    INSERT INTO loans (
      member_id, loan_code, principal_amount, interest_rate, total_payable,
      installment_amount, total_installments, paid_installments, paid_amount,
      frequency, start_date, next_due_date, status, purpose, guarantor_name, guarantor_phone
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertInstallment = db.prepare(`
    INSERT INTO installments (loan_id, member_id, installment_no, amount, paid_at, payment_method, trx_id, collected_by, receipt_no, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const loanIds: number[] = [];
  loansSeed.forEach((l, idx) => {
    const memberId = memberIds[l.member_idx];
    const res = insertLoan.run(
      memberId,
      l.loan_code,
      l.principal,
      l.rate,
      l.total_payable,
      l.installment_amount,
      l.total_installments,
      l.paid_installments,
      l.paid_amount,
      l.frequency,
      l.start_date,
      l.next_due_date,
      l.status,
      l.purpose,
      l.guarantor_name,
      l.guarantor_phone
    );
    const loanId = Number(res.lastInsertRowid);
    loanIds.push(loanId);

    // Seed recent 4 installments per loan for clean ledger history
    const startInst = Math.max(1, l.paid_installments - 3);
    for (let k = startInst; k <= l.paid_installments; k++) {
      const monthOffset = l.paid_installments - k;
      const d = new Date('2026-11-22T10:30:00Z');
      d.setDate(d.getDate() - monthOffset * 7 - idx * 2);
      const receipt = `RCP-${2026}${String(idx + 1).padStart(2, '0')}${String(k).padStart(3, '0')}`;
      const method = k % 3 === 0 ? 'bkash' : k % 4 === 0 ? 'nagad' : 'cash';
      insertInstallment.run(
        loanId,
        memberId,
        k,
        l.installment_amount,
        d.toISOString(),
        method,
        method === 'cash' ? '' : `TRX${908100 + idx * 50 + k}`,
        'মাহমুদুল হাসান',
        receipt,
        `${k} নং কিস্তি আদায়`
      );
    }
  });

  // Seed pending online payment requests
  const insertReq = db.prepare(`
    INSERT INTO payment_requests (member_id, loan_id, amount, method, sender_phone, trx_id, notes, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
  `);
  insertReq.run(memberIds[0], loanIds[0], 1400, 'bkash', '01711000101', 'BKS889120A', '২৭ তম কিস্তি বিকাশ পেমেন্ট');
  insertReq.run(memberIds[2], loanIds[2], 2240, 'nagad', '01911000103', 'NGD554019K', 'বকেয়া ২ কিস্তি একসাথে পরিশোধ');

  // Seed 4 Investor Profiles
  const investorsSeed = [
    {
      code: 'INV-01',
      name: 'বোরহান উদ্দিন রনি',
      username: 'burhanuddin_inv',
      phone: '01700000000',
      email: 'burhanuddinrony@gmail.com',
      photo: '/src/assets/images/investor_portrait_male_1_1795846315893.jpg',
      invested: 450000,
      share: 45,
      profit: 68500,
      withdrawn: 25000,
      joined: '2022-06-01',
    },
    {
      code: 'INV-02',
      name: 'রফিকুল ইসলাম চৌধুরী',
      username: 'rafiq_invest',
      phone: '01712990011',
      email: 'rafiq.investor@example.com',
      photo: '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
      invested: 250000,
      share: 25,
      profit: 38000,
      withdrawn: 12000,
      joined: '2022-08-15',
    },
    {
      code: 'INV-03',
      name: 'সালমা আক্তার লিজা',
      username: 'salma_invest',
      phone: '01815990022',
      email: '',
      photo: '/src/assets/images/investor_portrait_female_1_1795846317111.jpg',
      invested: 200000,
      share: 20,
      profit: 30400,
      withdrawn: 10000,
      joined: '2023-01-10',
    },
    {
      code: 'INV-04',
      name: 'কামরুল হাসান তানভীর',
      username: 'kamrul_invest',
      phone: '01914990033',
      email: '',
      photo: '/src/assets/images/member_portrait_male_1_1795846315826.jpg',
      invested: 100000,
      share: 10,
      profit: 15200,
      withdrawn: 0,
      joined: '2024-03-01',
    },
  ];

  const insertUser = db.prepare(`
    INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
    VALUES (?, ?, ?, NULL, ?, 'investor', ?, ?, 1)
  `);
  const insertInvestor = db.prepare(`
    INSERT INTO investors (user_id, investor_code, full_name, username, phone, email, photo_url, invested_amount, share_percent, total_profit_earned, profit_withdrawn, joined_at, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `);
  const insertInvTx = db.prepare(`
    INSERT INTO investor_transactions (investor_id, tx_type, amount, note, tx_date, recorded_by)
    VALUES (?, ?, ?, ?, ?, 'system')
  `);

  investorsSeed.forEach((inv, i) => {
    let userId: number | null = null;
    if (i === 0) {
      const superRow = db.prepare('SELECT id FROM users WHERE email = ?').get('burhanuddinrony@gmail.com') as { id: number } | undefined;
      userId = superRow ? superRow.id : null;
    } else {
      const uRes = insertUser.run(
        inv.email || null,
        inv.username,
        inv.phone,
        inv.name,
        inv.photo,
        JSON.stringify({ investorPortal: true })
      );
      userId = Number(uRes.lastInsertRowid);
    }

    const iRes = insertInvestor.run(
      userId,
      inv.code,
      inv.name,
      inv.username,
      inv.phone,
      inv.email,
      inv.photo,
      inv.invested,
      inv.share,
      inv.profit,
      inv.withdrawn,
      inv.joined
    );
    const invId = Number(iRes.lastInsertRowid);
    insertInvTx.run(invId, 'deposit', inv.invested, 'প্রাথমিক মূলধন বিনিয়োগ', inv.joined);
    insertInvTx.run(invId, 'profit', inv.profit, 'বার্ষিক লভ্যাংশ বণ্টন (২০২৩–২০২৬)', '2026-10-31');
    if (inv.withdrawn > 0) {
      insertInvTx.run(invId, 'withdrawal', inv.withdrawn, 'লভ্যাংশ উত্তোলন', '2026-11-10');
    }
  });

  // Seed initial transparent audit log entries
  const insertAudit = db.prepare(`
    INSERT INTO audit_logs (actor_email, actor_name, actor_role, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  insertAudit.run(
    'burhanuddinrony@gmail.com',
    'বোরহান উদ্দিন রনি',
    'superadmin',
    'SYSTEM_INIT',
    'ledger',
    'SURJODOY-DB',
    'সূর্যোদয় ক্ষুদ্রঋণ প্রকল্পের ২০২২–২০২৬ হিসাব ডাটাবেজ ও বিনিয়োগকারী প্রোফাইল সংযুক্ত করা হয়েছে।'
  );
  insertAudit.run(
    'staff.mahmud@surjodoy.org',
    'মাহমুদুল হাসান',
    'staff',
    'COLLECT_INSTALLMENT',
    'loan',
    'LN-2026-001',
    'রাহেলা বেগম (SRJ-1001) এর ২৬ তম কিস্তি ৳১,৪০০ আদায় সম্পন্ন হয়েছে।'
  );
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
