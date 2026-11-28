import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import { DB_PATH, db, hashPassword, initDatabase, logAudit, verifyPassword } from './server/db.ts';

dotenv.config();
initDatabase();

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SUPERADMIN_EMAIL = 'burhanuddinrony@gmail.com';

interface SessionPayload {
  userId: number;
  email: string;
  username: string;
  role: string;
  fullName: string;
  exp: number;
}

interface AuthedRequest extends Request {
  auth?: SessionPayload;
}

function signToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    return decoded;
  } catch {
    return null;
  }
}

function requireAuth(roles?: string[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = token ? verifyToken(token) : null;
    if (!session) {
      res.status(401).json({ error: 'অননুমোদিত প্রবেশ। অনুগ্রহ করে সাইন-ইন করুন।' });
      return;
    }
    const dbUser = db
      .prepare('SELECT id, role, is_active, email, username, full_name FROM users WHERE id = ?')
      .get(session.userId) as
      | { id: number; role: string; is_active: number; email: string | null; username: string | null; full_name: string }
      | undefined;

    if (!dbUser || dbUser.is_active !== 1) {
      res.status(403).json({ error: 'আপনার অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।' });
      return;
    }
    req.auth = {
      userId: dbUser.id,
      email: dbUser.email || '',
      username: dbUser.username || '',
      role: dbUser.role,
      fullName: dbUser.full_name,
      exp: session.exp,
    };
    if (roles && !roles.includes(dbUser.role)) {
      res.status(403).json({ error: 'এই অংশে প্রবেশের অনুমতি আপনার নেই।' });
      return;
    }
    next();
  };
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr || Date.now());
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function generateMemberNo(): string {
  const row = db.prepare('SELECT MAX(id) as maxId FROM members').get() as { maxId: number | null };
  const nextNum = 1001 + (row?.maxId || 0);
  return `SRJ-${nextNum}`;
}

function generateLoanCode(): string {
  const row = db.prepare('SELECT MAX(id) as maxId FROM loans').get() as { maxId: number | null };
  const year = new Date().getFullYear();
  const nextNum = (row?.maxId || 0) + 1;
  return `LN-${year}-${String(nextNum).padStart(3, '0')}`;
}

async function notifyWhatsAppIfConfigured(memberId: number | null, phone: string, message: string): Promise<void> {
  db.prepare(`
    INSERT INTO notifications (member_id, channel, recipient_phone, message, status)
    VALUES (?, 'whatsapp', ?, ?, ?)
  `).run(memberId, phone, message, process.env.WHATSAPP_WEBHOOK_URL ? 'dispatched' : 'ready_link');

  const webhook = process.env.WHATSAPP_WEBHOOK_URL;
  if (webhook) {
    try {
      const parsed = new URL(webhook);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        await fetch(webhook, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone, message }),
        });
      }
    } catch {
      // Non-blocking notification webhook failure
    }
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  // Health Check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'surjodoy-microfinance', timestamp: new Date().toISOString() });
  });

  // Auth Status
  app.get('/api/auth/status', (_req, res) => {
    const superUser = db
      .prepare('SELECT password_hash FROM users WHERE LOWER(email) = LOWER(?)')
      .get(SUPERADMIN_EMAIL) as { password_hash: string | null } | undefined;
    const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
    const needsSuperadminClaim = !hasEnvPasscode && (!superUser || !superUser.password_hash);
    res.json({
      needsSuperadminClaim,
      hasEnvPasscode,
      superadminEmail: SUPERADMIN_EMAIL,
      supabaseUrl: process.env.VITE_SUPABASE_URL || 'https://emlqdupekpnckvslphws.supabase.co',
    });
  });

  // One-time Superadmin Claim (when ADMIN_PASSCODE env is unset and no hash exists)
  app.post('/api/auth/claim-superadmin', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
      res.status(403).json({ error: 'সার্ভারে পাসকোড পূর্বেই নির্ধারিত রয়েছে।' });
      return;
    }
    if (!email || email.trim().toLowerCase() !== SUPERADMIN_EMAIL) {
      res.status(400).json({ error: `শুধুমাত্র ${SUPERADMIN_EMAIL} সুপার এডমিন দাবি করতে পারবেন।` });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: 'কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' });
      return;
    }

    const superUser = db
      .prepare('SELECT id, email, username, role, full_name, password_hash, photo_url, phone FROM users WHERE LOWER(email) = LOWER(?)')
      .get(SUPERADMIN_EMAIL) as
      | {
          id: number;
          email: string;
          username: string;
          role: string;
          full_name: string;
          password_hash: string | null;
          photo_url: string;
          phone: string;
        }
      | undefined;

    if (superUser && superUser.password_hash) {
      res.status(409).json({ error: 'সুপার এডমিন পাসওয়ার্ড ইতিমধ্যেই সেট করা হয়েছে। অনুগ্রহ করে সাইন-ইন করুন।' });
      return;
    }

    const hashed = hashPassword(password);
    let userId: number;
    if (superUser) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashed, superUser.id);
      userId = superUser.id;
    } else {
      const r = db
        .prepare(`
          INSERT INTO users (email, username, phone, password_hash, full_name, role, is_active)
          VALUES (?, 'burhanuddinrony', '01700000000', ?, 'বোরহান উদ্দিন রনি (সুপার এডমিন)', 'superadmin', 1)
        `)
        .run(SUPERADMIN_EMAIL, hashed);
      userId = Number(r.lastInsertRowid);
    }

    logAudit({
      actorEmail: SUPERADMIN_EMAIL,
      actorName: 'বোরহান উদ্দিন রনি',
      actorRole: 'superadmin',
      action: 'CLAIM_SUPERADMIN',
      entityType: 'user',
      entityId: String(userId),
      details: 'সুপার এডমিন প্রথমবারের মতো পাসওয়ার্ড সেটআপ সম্পন্ন করেছেন।',
    });

    const token = signToken({
      userId,
      email: SUPERADMIN_EMAIL,
      username: 'burhanuddinrony',
      role: 'superadmin',
      fullName: 'বোরহান উদ্দিন রনি (সুপার এডমিন)',
    });

    res.json({
      token,
      user: {
        id: userId,
        email: SUPERADMIN_EMAIL,
        username: 'burhanuddinrony',
        role: 'superadmin',
        fullName: 'বোরহান উদ্দিন রনি (সুপার এডমিন)',
        photoUrl: superUser?.photo_url || '',
        phone: superUser?.phone || '',
      },
    });
  });

  // Login (Email / Username / Phone + Password)
  app.post('/api/auth/login', (req, res) => {
    const { identifier, password } = req.body as { identifier?: string; password?: string };
    if (!identifier || !password) {
      res.status(400).json({ error: 'ইমেইল/ইউজারনেম/ফোন এবং পাসওয়ার্ড দিন।' });
      return;
    }
    const cleanId = identifier.trim();
    const user = db
      .prepare(`
        SELECT id, email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active
        FROM users
        WHERE LOWER(email) = LOWER(?) OR LOWER(username) = LOWER(?) OR phone = ?
      `)
      .get(cleanId, cleanId, cleanId) as
      | {
          id: number;
          email: string | null;
          username: string | null;
          phone: string | null;
          password_hash: string | null;
          full_name: string;
          role: string;
          photo_url: string;
          permissions_json: string;
          is_active: number;
        }
      | undefined;

    if (!user) {
      res.status(401).json({ error: 'সঠিক ইউজার তথ্য বা পাসওয়ার্ড পাওয়া যায়নি।' });
      return;
    }
    if (user.is_active !== 1) {
      res.status(403).json({ error: 'অ্যাকাউন্টটি স্থগিত করা হয়েছে।' });
      return;
    }

    let valid = false;
    if (
      user.email?.toLowerCase() === SUPERADMIN_EMAIL &&
      process.env.ADMIN_PASSCODE &&
      process.env.ADMIN_PASSCODE.trim().length > 0
    ) {
      const a = Buffer.from(password);
      const b = Buffer.from(process.env.ADMIN_PASSCODE.trim());
      valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    }

    if (!valid && user.password_hash) {
      valid = verifyPassword(password, user.password_hash);
    }

    if (!valid) {
      res.status(401).json({ error: 'পাসওয়ার্ড সঠিক নয়।' });
      return;
    }

    const token = signToken({
      userId: user.id,
      email: user.email || '',
      username: user.username || '',
      role: user.role,
      fullName: user.full_name,
    });

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email || '',
        username: user.username || '',
        phone: user.phone || '',
        role: user.role,
        fullName: user.full_name,
        photoUrl: user.photo_url || '',
        permissions: JSON.parse(user.permissions_json || '{}'),
      },
    });
  });

  // Member Self-Registration (Phone + Name + Password)
  app.post('/api/auth/register-member', (req, res) => {
    const { name, phone, email, password, address, occupation } = req.body as {
      name?: string;
      phone?: string;
      email?: string;
      password?: string;
      address?: string;
      occupation?: string;
    };

    if (!name?.trim() || !phone?.trim() || !password || password.length < 4) {
      res.status(400).json({ error: 'নাম, মোবাইল নম্বর এবং কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন।' });
      return;
    }

    const cleanPhone = phone.trim();
    const existingUser = db
      .prepare('SELECT id FROM users WHERE phone = ? OR (email IS NOT NULL AND email != "" AND LOWER(email) = LOWER(?))')
      .get(cleanPhone, email?.trim() || '__none__') as { id: number } | undefined;

    if (existingUser) {
      res.status(409).json({ error: 'এই মোবাইল নম্বর বা ইমেইলে ইতিমধ্যেই অ্যাকাউন্ট রয়েছে।' });
      return;
    }

    // Link existing member record by phone or create a new member
    let member = db.prepare('SELECT id, member_no, name FROM members WHERE phone = ?').get(cleanPhone) as
      | { id: number; member_no: string; name: string }
      | undefined;

    if (!member) {
      const memberNo = generateMemberNo();
      const mRes = db
        .prepare(`
          INSERT INTO members (member_no, name, phone, email, address, occupation, status, joined_at, created_by)
          VALUES (?, ?, ?, ?, ?, ?, 'active', ?, 'self-register')
        `)
        .run(
          memberNo,
          name.trim(),
          cleanPhone,
          email?.trim() || '',
          address?.trim() || '',
          occupation?.trim() || '',
          new Date().toISOString().slice(0, 10)
        );
      member = { id: Number(mRes.lastInsertRowid), member_no: memberNo, name: name.trim() };
    }

    const hashed = hashPassword(password);
    const uRes = db
      .prepare(`
        INSERT INTO users (email, username, phone, password_hash, full_name, role, permissions_json, is_active)
        VALUES (?, ?, ?, ?, ?, 'member', '{}', 1)
      `)
      .run(email?.trim() || null, member.member_no.toLowerCase(), cleanPhone, hashed, member.name);

    const userId = Number(uRes.lastInsertRowid);
    logAudit({
      actorEmail: cleanPhone,
      actorName: member.name,
      actorRole: 'member',
      action: 'MEMBER_REGISTER',
      entityType: 'member',
      entityId: member.member_no,
      details: `নতুন গ্রাহক ${member.name} (${member.member_no}) অনলাইনে নিবন্ধন করেছেন।`,
    });

    const token = signToken({
      userId,
      email: email?.trim() || '',
      username: member.member_no.toLowerCase(),
      role: 'member',
      fullName: member.name,
    });

    res.status(201).json({
      token,
      memberNo: member.member_no,
      user: {
        id: userId,
        email: email?.trim() || '',
        username: member.member_no.toLowerCase(),
        phone: cleanPhone,
        role: 'member',
        fullName: member.name,
        photoUrl: '',
      },
    });
  });

  // Current Authenticated User
  app.get('/api/auth/me', requireAuth(), (req: AuthedRequest, res) => {
    const u = db
      .prepare('SELECT id, email, username, phone, full_name, role, photo_url, permissions_json FROM users WHERE id = ?')
      .get(req.auth!.userId) as
      | {
          id: number;
          email: string | null;
          username: string | null;
          phone: string | null;
          full_name: string;
          role: string;
          photo_url: string;
          permissions_json: string;
        }
      | undefined;

    if (!u) {
      res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
      return;
    }
    res.json({
      id: u.id,
      email: u.email || '',
      username: u.username || '',
      phone: u.phone || '',
      fullName: u.full_name,
      role: u.role,
      photoUrl: u.photo_url || '',
      permissions: JSON.parse(u.permissions_json || '{}'),
    });
  });

  // Public Summary Stats
  app.get('/api/public/summary', (_req, res) => {
    const memberCount = (db.prepare('SELECT COUNT(*) as c FROM members').get() as { c: number }).c;
    const loanStats = db
      .prepare(`
        SELECT
          COALESCE(SUM(principal_amount), 0) as totalDisbursed,
          COALESCE(SUM(paid_amount), 0) as totalCollected,
          COALESCE(SUM(total_payable - paid_amount), 0) as totalOutstanding,
          COUNT(*) as totalLoans
        FROM loans
      `)
      .get() as { totalDisbursed: number; totalCollected: number; totalOutstanding: number; totalLoans: number };
    const investorTotal = (
      db.prepare('SELECT COALESCE(SUM(invested_amount), 0) as totalCapital FROM investors').get() as {
        totalCapital: number;
      }
    ).totalCapital;

    res.json({
      memberCount,
      ...loanStats,
      investorCapital: investorTotal,
    });
  });

  // Public Member & Kisti Lookup by Loan ID, Member ID, Phone, or Name
  app.get('/api/public/track', (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) {
      res.status(400).json({ error: 'সদস্য নম্বর (SRJ-001), ঋণ আইডি (J1/25) অথবা মোবাইল নম্বর লিখুন।' });
      return;
    }

    const memberSelect = `
      SELECT m.id, m.member_no, m.name, m.phone, m.address, m.occupation, m.photo_url, m.status, m.joined_at
      FROM members m
    `;

    let member = db
      .prepare(`${memberSelect} WHERE UPPER(m.member_no) = UPPER(?) OR m.phone = ? LIMIT 1`)
      .get(q, q) as
      | {
          id: number;
          member_no: string;
          name: string;
          phone: string;
          address: string;
          occupation: string;
          photo_url: string;
          status: string;
          joined_at: string;
        }
      | undefined;

    if (!member) {
      member = db
        .prepare(`
          ${memberSelect}
          JOIN loans l ON l.member_id = m.id
          WHERE UPPER(l.loan_code) = UPPER(?)
          LIMIT 1
        `)
        .get(q) as typeof member;
    }

    if (!member && q.length >= 3) {
      const likeQ = `%${q}%`;
      member = db
        .prepare(`
          ${memberSelect}
          LEFT JOIN loans l ON l.member_id = m.id
          WHERE m.phone LIKE ? OR UPPER(m.name) LIKE UPPER(?) OR UPPER(l.loan_code) LIKE UPPER(?)
          LIMIT 1
        `)
        .get(likeQ, likeQ, likeQ) as typeof member;
    }

    if (!member) {
      res.status(404).json({ error: 'এই নম্বর, ঋণ আইডি বা নামে কোনো তথ্য পাওয়া যায়নি।' });
      return;
    }

    const loans = db
      .prepare(`
        SELECT id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
               total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date, status, purpose, notes
        FROM loans
        WHERE member_id = ?
        ORDER BY id DESC
      `)
      .all(member.id);

    const installments = db
      .prepare(`
        SELECT i.id, i.loan_id, i.installment_no, i.amount, i.paid_at, i.payment_method, i.trx_id, i.receipt_no, i.notes, l.loan_code
        FROM installments i
        JOIN loans l ON l.id = i.loan_id
        WHERE i.member_id = ?
        ORDER BY i.id DESC
        LIMIT 60
      `)
      .all(member.id);

    const pendingRequests = db
      .prepare(`
        SELECT id, loan_id, amount, method, sender_phone, trx_id, status, created_at
        FROM payment_requests
        WHERE member_id = ?
        ORDER BY id DESC
        LIMIT 10
      `)
      .all(member.id);

    res.json({ member, loans, installments, pendingRequests });
  });

  // Public Online Payment Request Submission
  app.post('/api/public/payment-request', (req, res) => {
    const { memberId, loanId, amount, method, senderPhone, trxId, notes } = req.body as {
      memberId?: number;
      loanId?: number;
      amount?: number;
      method?: string;
      senderPhone?: string;
      trxId?: string;
      notes?: string;
    };

    if (!memberId || !loanId || !amount || amount <= 0 || !method || !senderPhone?.trim() || !trxId?.trim()) {
      res.status(400).json({ error: 'সকল পেমেন্ট তথ্য (পরিমাণ, মাধ্যম, নম্বর ও TrxID) সঠিকভাবে পূরণ করুন।' });
      return;
    }

    const loan = db.prepare('SELECT id, member_id, loan_code FROM loans WHERE id = ? AND member_id = ?').get(loanId, memberId) as
      | { id: number; member_id: number; loan_code: string }
      | undefined;
    if (!loan) {
      res.status(404).json({ error: 'সংশ্লিষ্ট ঋণ অ্যাকাউন্ট পাওয়া যায়নি।' });
      return;
    }

    const r = db
      .prepare(`
        INSERT INTO payment_requests (member_id, loan_id, amount, method, sender_phone, trx_id, notes, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')
      `)
      .run(memberId, loanId, Number(amount), method, senderPhone.trim(), trxId.trim().toUpperCase(), notes?.trim() || '');

    logAudit({
      actorEmail: senderPhone.trim(),
      actorName: 'অনলাইন গ্রাহক',
      actorRole: 'member',
      action: 'PAYMENT_REQUEST_SUBMITTED',
      entityType: 'payment_request',
      entityId: String(r.lastInsertRowid),
      details: `${loan.loan_code} এর বিপরীতে ৳${amount} (${method.toUpperCase()}, TrxID: ${trxId.trim().toUpperCase()}) পেমেন্ট অনুরোধ জমা হয়েছে।`,
    });

    res.status(201).json({
      id: Number(r.lastInsertRowid),
      message: 'আপনার পেমেন্ট অনুরোধটি সফলভাবে জমা হয়েছে। এডমিন অনুমোদনের পর কিস্তি আপডেট হবে।',
    });
  });

  // Authenticated Member Dashboard
  app.get('/api/member/dashboard', requireAuth(['member', 'superadmin', 'admin', 'staff']), (req: AuthedRequest, res) => {
    const u = db.prepare('SELECT phone, email, full_name, photo_url FROM users WHERE id = ?').get(req.auth!.userId) as {
      phone: string | null;
      email: string | null;
      full_name: string;
      photo_url: string;
    };

    const member = db
      .prepare('SELECT * FROM members WHERE phone = ? OR (email != "" AND LOWER(email) = LOWER(?)) LIMIT 1')
      .get(u.phone || '', u.email || '') as Record<string, unknown> | undefined;

    if (!member) {
      res.json({ member: null, loans: [], installments: [], paymentRequests: [] });
      return;
    }

    const loans = db.prepare('SELECT * FROM loans WHERE member_id = ? ORDER BY id DESC').all(member.id as number);
    const installments = db
      .prepare(`
        SELECT i.*, l.loan_code FROM installments i
        JOIN loans l ON l.id = i.loan_id
        WHERE i.member_id = ?
        ORDER BY i.id DESC
      `)
      .all(member.id as number);
    const paymentRequests = db
      .prepare('SELECT * FROM payment_requests WHERE member_id = ? ORDER BY id DESC')
      .all(member.id as number);

    res.json({ member, loans, installments, paymentRequests });
  });

  // Update Own Profile (Member or Investor or Staff)
  app.patch('/api/member/profile', requireAuth(), (req: AuthedRequest, res) => {
    const { email, phone, photoUrl, fullName } = req.body as {
      email?: string;
      phone?: string;
      photoUrl?: string;
      fullName?: string;
    };

    const current = db.prepare('SELECT id, email, phone, photo_url, full_name, role FROM users WHERE id = ?').get(req.auth!.userId) as {
      id: number;
      email: string | null;
      phone: string | null;
      photo_url: string;
      full_name: string;
      role: string;
    };

    const nextEmail = email !== undefined ? email.trim() : current.email;
    const nextPhone = phone !== undefined ? phone.trim() : current.phone;
    const nextPhoto = photoUrl !== undefined ? photoUrl.trim() : current.photo_url;
    const nextName = fullName !== undefined && fullName.trim() ? fullName.trim() : current.full_name;

    db.prepare('UPDATE users SET email = ?, phone = ?, photo_url = ?, full_name = ? WHERE id = ?').run(
      nextEmail || null,
      nextPhone || null,
      nextPhoto || '',
      nextName,
      current.id
    );

    if (current.role === 'investor') {
      db.prepare('UPDATE investors SET email = ?, phone = ?, photo_url = ?, full_name = ? WHERE user_id = ?').run(
        nextEmail || '',
        nextPhone || '',
        nextPhoto || '',
        nextName,
        current.id
      );
    }

    if (current.phone) {
      db.prepare('UPDATE members SET email = ?, phone = ?, photo_url = ? WHERE phone = ?').run(
        nextEmail || '',
        nextPhone || current.phone,
        nextPhoto || '',
        current.phone
      );
    }

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: nextName,
      actorRole: req.auth!.role,
      action: 'PROFILE_UPDATE',
      entityType: 'user',
      entityId: String(current.id),
      details: `${nextName} নিজের প্রোফাইল (ইমেইল/ফোন/ছবি) হালনাগাদ করেছেন।`,
    });

    res.json({ ok: true, email: nextEmail || '', phone: nextPhone || '', photoUrl: nextPhoto || '', fullName: nextName });
  });

  // Investor Portal Dashboard
  app.get('/api/investor/dashboard', requireAuth(['investor', 'superadmin', 'admin']), (req: AuthedRequest, res) => {
    const investor = db
      .prepare('SELECT * FROM investors WHERE user_id = ? OR LOWER(email) = LOWER(?) LIMIT 1')
      .get(req.auth!.userId, req.auth!.email || '__none__') as Record<string, unknown> | undefined;

    if (!investor) {
      res.status(404).json({ error: 'বিনিয়োগকারী প্রোফাইল পাওয়া যায়নি।' });
      return;
    }

    const transactions = db
      .prepare('SELECT * FROM investor_transactions WHERE investor_id = ? ORDER BY id DESC')
      .all(investor.id as number);

    const fundSummary = db
      .prepare(`
        SELECT
          (SELECT COALESCE(SUM(invested_amount), 0) FROM investors) as totalPoolCapital,
          (SELECT COALESCE(SUM(principal_amount), 0) FROM loans) as totalDisbursed,
          (SELECT COALESCE(SUM(paid_amount), 0) FROM loans) as totalCollected
      `)
      .get();

    res.json({ investor, transactions, fundSummary });
  });

  // Admin Overview & Chart Analytics
  app.get('/api/admin/overview', requireAuth(['superadmin', 'admin', 'staff', 'viewer']), (_req, res) => {
    const summary = db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM members) as totalMembers,
          (SELECT COUNT(*) FROM members WHERE status = 'active') as activeMembers,
          (SELECT COUNT(*) FROM members WHERE status = 'overdue') as overdueMembers,
          (SELECT COUNT(*) FROM loans) as totalLoans,
          (SELECT COUNT(*) FROM loans WHERE status = 'active') as activeLoans,
          (SELECT COUNT(*) FROM loans WHERE status = 'overdue') as overdueLoans,
          (SELECT COUNT(*) FROM loans WHERE status = 'closed') as closedLoans,
          (SELECT COALESCE(SUM(principal_amount), 0) FROM loans) as totalDisbursed,
          (SELECT COALESCE(SUM(total_payable - principal_amount), 0) FROM loans) as totalProfit,
          (SELECT COALESCE(SUM(total_payable), 0) FROM loans) as totalPayable,
          (SELECT COALESCE(SUM(paid_amount), 0) FROM loans) as totalCollected,
          (SELECT COALESCE(SUM(total_payable - paid_amount), 0) FROM loans WHERE status != 'closed') as totalDue,
          (SELECT COALESCE(SUM(initial_capital), 0) FROM investors) as initialCapital,
          (SELECT COALESCE(SUM(monthly_savings), 0) FROM investors) as totalSavings,
          (SELECT COALESCE(SUM(invested_amount), 0) FROM investors) as totalInvestorCapital,
          (SELECT COALESCE(SUM(amount), 0) FROM other_ledger WHERE entry_type = 'income') as otherIncomeTotal,
          (SELECT COALESCE(SUM(amount), 0) FROM other_ledger WHERE entry_type = 'expense') as otherExpenseTotal,
          (SELECT COUNT(*) FROM payment_requests WHERE status = 'pending') as pendingPayments
      `)
      .get() as Record<string, number>;

    const recentInstallments = db
      .prepare(`
        SELECT i.*, m.name as member_name, m.member_no, m.phone as member_phone, m.photo_url as member_photo, l.loan_code
        FROM installments i
        JOIN members m ON m.id = i.member_id
        JOIN loans l ON l.id = i.loan_id
        ORDER BY i.paid_at DESC, i.id DESC
        LIMIT 12
      `)
      .all();

    const pendingRequests = db
      .prepare(`
        SELECT pr.*, m.name as member_name, m.member_no, m.phone as member_phone, l.loan_code
        FROM payment_requests pr
        JOIN members m ON m.id = pr.member_id
        JOIN loans l ON l.id = pr.loan_id
        ORDER BY CASE WHEN pr.status = 'pending' THEN 0 ELSE 1 END, pr.id DESC
      `)
      .all();

    // Compute real monthly cashflow series from SQLite installments & loans
    const collectedByMonth = db
      .prepare(`
        SELECT substr(paid_at, 1, 7) as ym, COALESCE(SUM(amount), 0) as total
        FROM installments
        WHERE length(paid_at) >= 7
        GROUP BY ym
      `)
      .all() as Array<{ ym: string; total: number }>;

    const disbursedByMonth = db
      .prepare(`
        SELECT substr(start_date, 1, 7) as ym, COALESCE(SUM(principal_amount), 0) as total
        FROM loans
        WHERE length(start_date) >= 7
        GROUP BY ym
      `)
      .all() as Array<{ ym: string; total: number }>;

    const cMap = new Map(collectedByMonth.map((r) => [r.ym, r.total]));
    const dMap = new Map(disbursedByMonth.map((r) => [r.ym, r.total]));
    const allMonths = Array.from(new Set([...cMap.keys(), ...dMap.keys()])).sort().slice(-12);

    const bnMonths: Record<string, string> = {
      '01': 'জানু',
      '02': 'ফেব্রু',
      '03': 'মার্চ',
      '04': 'এপ্রিল',
      '05': 'মে',
      '06': 'জুন',
      '07': 'জুলাই',
      '08': 'আগস্ট',
      '09': 'সেপ্টে',
      '10': 'অক্টো',
      '11': 'নভে',
      '12': 'ডিসে',
    };
    const toBnDigits = (s: string) => s.replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)]);
    const monthlySeries = allMonths.map((ym) => {
      const [y, m] = ym.split('-');
      return {
        month: `${bnMonths[m] || m} '${toBnDigits((y || '').slice(-2))}`,
        collected: cMap.get(ym) || 0,
        disbursed: dMap.get(ym) || 0,
      };
    });

    let forecast = {
      currentBalance: 5650,
      completedProfitNote: 247500,
      nextMonthExpectedCollection: 372000,
      nextMonthEstimatedRisk: 74400,
      nextMonthLoanableAmount: 303250,
      pdfReportedCollected: 4884500,
      pdfReportedDue: 2549500,
    };
    try {
      const seedPath = path.resolve(process.cwd(), 'server', 'pdf-seed.json');
      if (fs.existsSync(seedPath)) {
        const meta = JSON.parse(fs.readFileSync(seedPath, 'utf8')).meta;
        if (meta) {
          forecast = {
            currentBalance: meta.currentBalance ?? 5650,
            completedProfitNote: meta.completedProfitNote ?? 247500,
            nextMonthExpectedCollection: meta.nextMonthExpectedCollection ?? 372000,
            nextMonthEstimatedRisk: meta.nextMonthEstimatedRisk ?? 74400,
            nextMonthLoanableAmount: meta.nextMonthLoanableAmount ?? 303250,
            pdfReportedCollected: meta.pdfReportedCollected ?? 4884500,
            pdfReportedDue: meta.pdfReportedDue ?? 2549500,
          };
        }
      }
    } catch {
      // Fallback to defaults
    }

    res.json({ summary: { ...summary, ...forecast }, recentInstallments, pendingRequests, monthlySeries });
  });

  // Admin: Other Income, Other Expense, Founder Savings Matrix & Charge Rules (Visible to Admin, Staff, Viewer, Superadmin)
  app.get('/api/admin/other-ledger', requireAuth(['superadmin', 'admin', 'staff', 'viewer']), (_req, res) => {
    const income = db
      .prepare("SELECT * FROM other_ledger WHERE entry_type = 'income' ORDER BY serial_no DESC, id DESC")
      .all();
    const expense = db
      .prepare("SELECT * FROM other_ledger WHERE entry_type = 'expense' ORDER BY serial_no DESC, id DESC")
      .all();

    let founderMonthlySavings: Array<Record<string, unknown>> = [];
    try {
      const seedPath = path.resolve(process.cwd(), 'server', 'pdf-seed.json');
      if (fs.existsSync(seedPath)) {
        founderMonthlySavings = JSON.parse(fs.readFileSync(seedPath, 'utf8')).founderMonthlySavings || [];
      }
    } catch {
      founderMonthlySavings = [];
    }

    res.json({
      income,
      expense,
      founderMonthlySavings,
      loanChargeRules: [
        { range: '১ – ১০,০০০ টাকা', fee: 200 },
        { range: '১১,০০০ – ৩০,০০০ টাকা', fee: 300 },
        { range: '৩১,০০০ – ৫০,০০০ টাকা', fee: 400 },
        { range: '৫১,০০০ – ১,০০,০০০ টাকা', fee: 500 },
      ],
    });
  });

  app.post('/api/admin/other-ledger', requireAuth(['superadmin', 'admin']), (req: AuthedRequest, res) => {
    const { entryType, entryMonth, description, amount } = req.body as {
      entryType: 'income' | 'expense';
      entryMonth?: string;
      description: string;
      amount: number;
    };

    if ((entryType !== 'income' && entryType !== 'expense') || !description?.trim() || !amount || amount <= 0) {
      res.status(400).json({ error: 'ধরন (আয়/ব্যয়), বিবরণ এবং সঠিক পরিমাণ দিন।' });
      return;
    }

    const maxSerial = (
      db
        .prepare('SELECT COALESCE(MAX(serial_no), 0) as m FROM other_ledger WHERE entry_type = ?')
        .get(entryType) as { m: number }
    ).m;

    const r = db
      .prepare(`
        INSERT INTO other_ledger (entry_type, serial_no, entry_month, description, amount)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(entryType, maxSerial + 1, entryMonth?.trim() || 'নভেম্বর ২০২৬', description.trim(), Number(amount));

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: entryType === 'income' ? 'ADD_OTHER_INCOME' : 'ADD_OTHER_EXPENSE',
      entityType: 'other_ledger',
      entityId: String(r.lastInsertRowid),
      details: `${entryType === 'income' ? 'অন্যান্য আয়' : 'অন্যান্য ব্যয়'}: ${description.trim()} — ৳${amount} এন্ট্রি করা হয়েছে।`,
    });

    res.status(201).json({ id: Number(r.lastInsertRowid), serialNo: maxSerial + 1 });
  });

  // Admin: List Members with Loans (Fast Map Grouping for 161+ records)
  app.get('/api/admin/members', requireAuth(['superadmin', 'admin', 'staff', 'viewer']), (_req, res) => {
    const members = db.prepare('SELECT * FROM members ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    const loans = db.prepare('SELECT * FROM loans ORDER BY id DESC').all() as Array<Record<string, unknown>>;
    const installments = db.prepare('SELECT * FROM installments ORDER BY paid_at DESC, id DESC LIMIT 2000').all() as Array<
      Record<string, unknown>
    >;

    const loansByMember = new Map<number, Array<Record<string, unknown>>>();
    for (const l of loans) {
      const mid = Number(l.member_id);
      const arr = loansByMember.get(mid) || [];
      arr.push(l);
      loansByMember.set(mid, arr);
    }

    const instByMember = new Map<number, Array<Record<string, unknown>>>();
    for (const ins of installments) {
      const mid = Number(ins.member_id);
      const arr = instByMember.get(mid) || [];
      arr.push(ins);
      instByMember.set(mid, arr);
    }

    const result = members.map((m) => {
      const mid = Number(m.id);
      return {
        ...m,
        loans: loansByMember.get(mid) || [],
        recentInstallments: instByMember.get(mid) || [],
      };
    });
    res.json(result);
  });

  // Admin: Create Member (and optional initial loan)
  app.post('/api/admin/members', requireAuth(['superadmin', 'admin', 'staff']), (req: AuthedRequest, res) => {
    const {
      memberNo,
      name,
      fatherOrHusband,
      phone,
      email,
      nid,
      address,
      occupation,
      photoUrl,
      initialLoan,
    } = req.body as {
      memberNo?: string;
      name?: string;
      fatherOrHusband?: string;
      phone?: string;
      email?: string;
      nid?: string;
      address?: string;
      occupation?: string;
      photoUrl?: string;
      initialLoan?: {
        principalAmount: number;
        interestRate: number;
        totalInstallments: number;
        frequency: string;
        purpose?: string;
        guarantorName?: string;
        guarantorPhone?: string;
      };
    };

    if (!name?.trim() || !phone?.trim()) {
      res.status(400).json({ error: 'গ্রাহকের নাম এবং মোবাইল নম্বর আবশ্যক।' });
      return;
    }

    const assignedNo = memberNo?.trim() ? memberNo.trim().toUpperCase() : generateMemberNo();
    const existing = db.prepare('SELECT id FROM members WHERE UPPER(member_no) = UPPER(?)').get(assignedNo);
    if (existing) {
      res.status(409).json({ error: `সদস্য নং ${assignedNo} ইতিমধ্যেই ব্যবহৃত হয়েছে।` });
      return;
    }

    const joinedAt = new Date().toISOString().slice(0, 10);
    const mRes = db
      .prepare(`
        INSERT INTO members (member_no, name, father_or_husband, phone, email, nid, address, occupation, photo_url, status, joined_at, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
      `)
      .run(
        assignedNo,
        name.trim(),
        fatherOrHusband?.trim() || '',
        phone.trim(),
        email?.trim() || '',
        nid?.trim() || '',
        address?.trim() || '',
        occupation?.trim() || '',
        photoUrl?.trim() || '',
        joinedAt,
        req.auth!.email || req.auth!.username
      );
    const memberId = Number(mRes.lastInsertRowid);

    let createdLoanCode = '';
    if (initialLoan && initialLoan.principalAmount > 0 && initialLoan.totalInstallments > 0) {
      const principal = Number(initialLoan.principalAmount);
      const rate = Number(initialLoan.interestRate ?? 12);
      const totalPayable = Math.round(principal + (principal * rate) / 100);
      const instCount = Number(initialLoan.totalInstallments);
      const instAmount = Math.ceil(totalPayable / instCount);
      createdLoanCode = generateLoanCode();
      const freqDays = initialLoan.frequency === 'daily' ? 1 : initialLoan.frequency === 'monthly' ? 30 : 7;

      db.prepare(`
        INSERT INTO loans (
          member_id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
          total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date,
          status, purpose, guarantor_name, guarantor_phone
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'active', ?, ?, ?)
      `).run(
        memberId,
        createdLoanCode,
        principal,
        rate,
        totalPayable,
        instAmount,
        instCount,
        initialLoan.frequency || 'weekly',
        joinedAt,
        addDays(joinedAt, freqDays),
        initialLoan.purpose?.trim() || 'ব্যবসায়িক মূলধন',
        initialLoan.guarantorName?.trim() || '',
        initialLoan.guarantorPhone?.trim() || ''
      );
    }

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'CREATE_MEMBER',
      entityType: 'member',
      entityId: assignedNo,
      details: `নতুন গ্রাহক ${name.trim()} (${assignedNo}) যোগ করা হয়েছে${createdLoanCode ? ` ও ঋণ ${createdLoanCode} ইস্যু হয়েছে` : ''}।`,
    });

    res.status(201).json({ id: memberId, memberNo: assignedNo, loanCode: createdLoanCode });
  });

  // Admin: Issue New Loan to Existing Member
  app.post('/api/admin/members/:id/loans', requireAuth(['superadmin', 'admin', 'staff']), (req: AuthedRequest, res) => {
    const memberId = Number(req.params.id);
    const { principalAmount, interestRate, totalInstallments, frequency, purpose, guarantorName, guarantorPhone } =
      req.body as {
        principalAmount: number;
        interestRate: number;
        totalInstallments: number;
        frequency: string;
        purpose?: string;
        guarantorName?: string;
        guarantorPhone?: string;
      };

    const member = db.prepare('SELECT id, member_no, name FROM members WHERE id = ?').get(memberId) as
      | { id: number; member_no: string; name: string }
      | undefined;
    if (!member) {
      res.status(404).json({ error: 'গ্রাহক পাওয়া যায়নি।' });
      return;
    }
    if (!principalAmount || principalAmount <= 0 || !totalInstallments || totalInstallments <= 0) {
      res.status(400).json({ error: 'সঠিক ঋণের পরিমাণ ও কিস্তি সংখ্যা দিন।' });
      return;
    }

    const principal = Number(principalAmount);
    const rate = Number(interestRate ?? 12);
    const totalPayable = Math.round(principal + (principal * rate) / 100);
    const instCount = Number(totalInstallments);
    const instAmount = Math.ceil(totalPayable / instCount);
    const loanCode = generateLoanCode();
    const startDate = new Date().toISOString().slice(0, 10);
    const freqDays = frequency === 'daily' ? 1 : frequency === 'monthly' ? 30 : 7;

    db.prepare(`
      INSERT INTO loans (
        member_id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
        total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date,
        status, purpose, guarantor_name, guarantor_phone
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'active', ?, ?, ?)
    `).run(
      memberId,
      loanCode,
      principal,
      rate,
      totalPayable,
      instAmount,
      instCount,
      frequency || 'weekly',
      startDate,
      addDays(startDate, freqDays),
      purpose?.trim() || '',
      guarantorName?.trim() || '',
      guarantorPhone?.trim() || ''
    );

    db.prepare("UPDATE members SET status = 'active' WHERE id = ?").run(memberId);

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'CREATE_LOAN',
      entityType: 'loan',
      entityId: loanCode,
      details: `${member.name} (${member.member_no}) এর নামে ৳${principal} টাকার নতুন ঋণ (${loanCode}) অনুমোদন করা হয়েছে।`,
    });

    res.status(201).json({ loanCode, totalPayable, installmentAmount: instAmount });
  });

  // Admin: Collect Installment (Kisti Adai)
  app.post('/api/admin/installments', requireAuth(['superadmin', 'admin', 'staff']), async (req: AuthedRequest, res) => {
    const { loanId, amount, paymentMethod, trxId, notes } = req.body as {
      loanId: number;
      amount: number;
      paymentMethod?: string;
      trxId?: string;
      notes?: string;
    };

    const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(loanId) as
      | {
          id: number;
          member_id: number;
          loan_code: string;
          total_payable: number;
          installment_amount: number;
          total_installments: number;
          paid_installments: number;
          paid_amount: number;
          frequency: string;
          next_due_date: string;
          status: string;
        }
      | undefined;

    if (!loan) {
      res.status(404).json({ error: 'ঋণ অ্যাকাউন্ট পাওয়া যায়নি।' });
      return;
    }
    if (!amount || amount <= 0) {
      res.status(400).json({ error: 'সঠিক টাকার পরিমাণ দিন।' });
      return;
    }

    const member = db.prepare('SELECT id, member_no, name, phone FROM members WHERE id = ?').get(loan.member_id) as {
      id: number;
      member_no: string;
      name: string;
      phone: string;
    };

    const newPaidAmount = loan.paid_amount + Number(amount);
    const kistiSteps = Math.max(1, Math.round(Number(amount) / loan.installment_amount));
    const newPaidInst = Math.min(loan.total_installments, loan.paid_installments + kistiSteps);
    const isClosed = newPaidAmount >= loan.total_payable || newPaidInst >= loan.total_installments;
    const freqDays = loan.frequency === 'daily' ? 1 : loan.frequency === 'monthly' ? 30 : 7;
    const nextDue = isClosed ? loan.next_due_date : addDays(new Date().toISOString().slice(0, 10), freqDays);
    const nextStatus = isClosed ? 'closed' : 'active';
    const receiptNo = `RCP-${Date.now().toString().slice(-6)}-${newPaidInst}`;
    const paidAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO installments (loan_id, member_id, installment_no, amount, paid_at, payment_method, trx_id, collected_by, receipt_no, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      loan.id,
      loan.member_id,
      newPaidInst,
      Number(amount),
      paidAt,
      paymentMethod || 'cash',
      trxId?.trim() || '',
      req.auth!.fullName,
      receiptNo,
      notes?.trim() || `${newPaidInst} নং কিস্তি আদায়`
    );

    db.prepare(`
      UPDATE loans SET paid_installments = ?, paid_amount = ?, next_due_date = ?, status = ? WHERE id = ?
    `).run(newPaidInst, newPaidAmount, nextDue, nextStatus, loan.id);

    db.prepare('UPDATE members SET status = ? WHERE id = ?').run(isClosed ? 'completed' : 'active', member.id);

    const remaining = Math.max(0, loan.total_payable - newPaidAmount);
    await notifyWhatsAppIfConfigured(
      member.id,
      member.phone,
      `সূর্যোদয় ক্ষুদ্রঋণ: প্রিয় ${member.name} (${member.member_no}), আপনার ${newPaidInst}/${loan.total_installments} তম কিস্তি ৳${amount} জমা হয়েছে। রসিদ: ${receiptNo}, অবশিষ্ট বকেয়া: ৳${remaining}।`
    );

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'COLLECT_INSTALLMENT',
      entityType: 'loan',
      entityId: loan.loan_code,
      details: `${member.name} (${member.member_no}) এর ${newPaidInst} নং কিস্তি ৳${amount} আদায় হয়েছে (রসিদ: ${receiptNo})।`,
      beforeObj: { paidInstallments: loan.paid_installments, paidAmount: loan.paid_amount },
      afterObj: { paidInstallments: newPaidInst, paidAmount: newPaidAmount, receiptNo },
    });

    res.status(201).json({
      receiptNo,
      installmentNo: newPaidInst,
      paidAmount: newPaidAmount,
      remaining,
      status: nextStatus,
    });
  });

  // Admin: Approve or Reject Online Payment Request
  app.post(
    '/api/admin/payment-requests/:id/decide',
    requireAuth(['superadmin', 'admin', 'staff']),
    async (req: AuthedRequest, res) => {
      const reqId = Number(req.params.id);
      const { decision } = req.body as { decision?: 'approved' | 'rejected' };
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'সঠিক সিদ্ধান্ত নির্বাচন করুন।' });
        return;
      }

      const pr = db.prepare('SELECT * FROM payment_requests WHERE id = ?').get(reqId) as
        | {
            id: number;
            member_id: number;
            loan_id: number;
            amount: number;
            method: string;
            sender_phone: string;
            trx_id: string;
            status: string;
          }
        | undefined;

      if (!pr || pr.status !== 'pending') {
        res.status(404).json({ error: 'অপেক্ষমাণ পেমেন্ট অনুরোধ পাওয়া যায়নি।' });
        return;
      }

      const reviewedAt = new Date().toISOString();
      db.prepare('UPDATE payment_requests SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?').run(
        decision,
        req.auth!.fullName,
        reviewedAt,
        pr.id
      );

      if (decision === 'approved') {
        const loan = db.prepare('SELECT * FROM loans WHERE id = ?').get(pr.loan_id) as {
          id: number;
          member_id: number;
          loan_code: string;
          total_payable: number;
          installment_amount: number;
          total_installments: number;
          paid_installments: number;
          paid_amount: number;
          frequency: string;
          next_due_date: string;
        };
        const member = db.prepare('SELECT id, member_no, name, phone FROM members WHERE id = ?').get(pr.member_id) as {
          id: number;
          member_no: string;
          name: string;
          phone: string;
        };

        const newPaidAmount = loan.paid_amount + pr.amount;
        const kistiSteps = Math.max(1, Math.round(pr.amount / loan.installment_amount));
        const newPaidInst = Math.min(loan.total_installments, loan.paid_installments + kistiSteps);
        const isClosed = newPaidAmount >= loan.total_payable || newPaidInst >= loan.total_installments;
        const freqDays = loan.frequency === 'daily' ? 1 : loan.frequency === 'monthly' ? 30 : 7;
        const nextDue = isClosed ? loan.next_due_date : addDays(new Date().toISOString().slice(0, 10), freqDays);
        const receiptNo = `ONL-${Date.now().toString().slice(-6)}-${newPaidInst}`;

        db.prepare(`
          INSERT INTO installments (loan_id, member_id, installment_no, amount, paid_at, payment_method, trx_id, collected_by, receipt_no, notes)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          loan.id,
          loan.member_id,
          newPaidInst,
          pr.amount,
          reviewedAt,
          pr.method,
          pr.trx_id,
          `${req.auth!.fullName} (অনলাইন অনুমোদন)`,
          receiptNo,
          `অনলাইন পেমেন্ট অনুমোদিত (${pr.method.toUpperCase()} - ${pr.trx_id})`
        );

        db.prepare('UPDATE loans SET paid_installments = ?, paid_amount = ?, next_due_date = ?, status = ? WHERE id = ?').run(
          newPaidInst,
          newPaidAmount,
          nextDue,
          isClosed ? 'closed' : 'active',
          loan.id
        );
        db.prepare('UPDATE members SET status = ? WHERE id = ?').run(isClosed ? 'completed' : 'active', member.id);

        await notifyWhatsAppIfConfigured(
          member.id,
          member.phone,
          `সূর্যোদয় ক্ষুদ্রঋণ: আপনার অনলাইন পেমেন্ট ৳${pr.amount} (TrxID: ${pr.trx_id}) অনুমোদিত হয়েছে। রসিদ: ${receiptNo}।`
        );
      }

      logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: decision === 'approved' ? 'APPROVE_PAYMENT' : 'REJECT_PAYMENT',
        entityType: 'payment_request',
        entityId: String(pr.id),
        details: `TrxID ${pr.trx_id} (৳${pr.amount}) পেমেন্ট অনুরোধ ${decision === 'approved' ? 'অনুমোদন' : 'বাতিল'} করা হয়েছে।`,
      });

      res.json({ ok: true, decision });
    }
  );

  // Admin: Investors List & Create & Credential Reset
  app.get('/api/admin/investors', requireAuth(['superadmin', 'admin', 'staff', 'viewer']), (_req, res) => {
    const investors = db.prepare('SELECT * FROM investors ORDER BY invested_amount DESC').all() as Array<
      Record<string, unknown>
    >;
    const txs = db.prepare('SELECT * FROM investor_transactions ORDER BY id DESC').all() as Array<
      Record<string, unknown>
    >;
    const enriched = investors.map((inv) => {
      const userRow = inv.user_id
        ? (db.prepare('SELECT password_hash FROM users WHERE id = ?').get(inv.user_id as number) as
            | { password_hash: string | null }
            | undefined)
        : undefined;
      return {
        ...inv,
        hasPassword: Boolean(userRow?.password_hash),
        transactions: txs.filter((t) => t.investor_id === inv.id),
      };
    });
    res.json(enriched);
  });

  app.post('/api/admin/investors', requireAuth(['superadmin', 'admin']), (req: AuthedRequest, res) => {
    const { fullName, username, password, phone, email, investedAmount, sharePercent, photoUrl } = req.body as {
      fullName: string;
      username?: string;
      password?: string;
      phone?: string;
      email?: string;
      investedAmount: number;
      sharePercent: number;
      photoUrl?: string;
    };

    if (!fullName?.trim()) {
      res.status(400).json({ error: 'বিনিয়োগকারীর নাম আবশ্যক।' });
      return;
    }

    // Generate clean username from name if not supplied
    const baseSlug =
      username?.trim().toLowerCase().replace(/[^a-z0-9_]/g, '') ||
      `inv_${fullName
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 8) || Date.now().toString().slice(-5)}`;
    const uniqueUsername = `${baseSlug}_${Math.floor(10 + Math.random() * 89)}`;
    const finalUsername = username?.trim() ? username.trim().toLowerCase() : uniqueUsername;
    const rawPassword = password?.trim() || `SRJ@${Math.floor(100000 + Math.random() * 899999)}`;

    const existingUser = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(finalUsername);
    if (existingUser) {
      res.status(409).json({ error: `ইউজারনেম ${finalUsername} ইতিমধ্যেই ব্যবহৃত হয়েছে।` });
      return;
    }

    const hashed = hashPassword(rawPassword);
    const uRes = db
      .prepare(`
        INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
        VALUES (?, ?, ?, ?, ?, 'investor', ?, '{"investorPortal":true}', 1)
      `)
      .run(email?.trim() || null, finalUsername, phone?.trim() || null, hashed, fullName.trim(), photoUrl?.trim() || '');

    const userId = Number(uRes.lastInsertRowid);
    const countRow = db.prepare('SELECT COUNT(*) as c FROM investors').get() as { c: number };
    const investorCode = `INV-${String(countRow.c + 1).padStart(2, '0')}`;
    const joinedAt = new Date().toISOString().slice(0, 10);

    const invRes = db
      .prepare(`
        INSERT INTO investors (user_id, investor_code, full_name, username, phone, email, photo_url, invested_amount, share_percent, total_profit_earned, profit_withdrawn, joined_at, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'active')
      `)
      .run(
        userId,
        investorCode,
        fullName.trim(),
        finalUsername,
        phone?.trim() || '',
        email?.trim() || '',
        photoUrl?.trim() || '',
        Number(investedAmount || 0),
        Number(sharePercent || 0),
        joinedAt
      );

    const investorId = Number(invRes.lastInsertRowid);
    if (investedAmount > 0) {
      db.prepare(`
        INSERT INTO investor_transactions (investor_id, tx_type, amount, note, tx_date, recorded_by)
        VALUES (?, 'deposit', ?, 'প্রাথমিক বিনিয়োগ', ?, ?)
      `).run(investorId, Number(investedAmount), joinedAt, req.auth!.fullName);
    }

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'CREATE_INVESTOR',
      entityType: 'investor',
      entityId: investorCode,
      details: `নতুন বিনিয়োগকারী ${fullName.trim()} (${investorCode}) যোগ করা হয়েছে এবং ইউজারনেম '${finalUsername}' তৈরি হয়েছে।`,
    });

    res.status(201).json({
      id: investorId,
      investorCode,
      username: finalUsername,
      generatedPassword: rawPassword,
    });
  });

  // Admin: Generate / Reset Investor Username & Password
  app.post('/api/admin/investors/:id/reset-credentials', requireAuth(['superadmin', 'admin']), (req: AuthedRequest, res) => {
    const investorId = Number(req.params.id);
    const { customPassword } = req.body as { customPassword?: string };
    const inv = db.prepare('SELECT * FROM investors WHERE id = ?').get(investorId) as
      | { id: number; user_id: number | null; full_name: string; username: string; investor_code: string }
      | undefined;

    if (!inv) {
      res.status(404).json({ error: 'বিনিয়োগকারী পাওয়া যায়নি।' });
      return;
    }

    const newPassword = customPassword?.trim() || `SRJ@${Math.floor(100000 + Math.random() * 899999)}`;
    const hashed = hashPassword(newPassword);

    if (inv.user_id) {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashed, inv.user_id);
    } else {
      const uRes = db
        .prepare(`
          INSERT INTO users (username, password_hash, full_name, role, permissions_json, is_active)
          VALUES (?, ?, ?, 'investor', '{"investorPortal":true}', 1)
        `)
        .run(inv.username, hashed, inv.full_name);
      db.prepare('UPDATE investors SET user_id = ? WHERE id = ?').run(Number(uRes.lastInsertRowid), inv.id);
    }

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'RESET_INVESTOR_PASSWORD',
      entityType: 'investor',
      entityId: inv.investor_code,
      details: `বিনিয়োগকারী ${inv.full_name} (${inv.username}) এর লগইন পাসওয়ার্ড রিসেট করা হয়েছে।`,
    });

    res.json({ username: inv.username, generatedPassword: newPassword });
  });

  // Admin: Record Investor Deposit / Profit / Withdrawal
  app.post('/api/admin/investors/:id/transactions', requireAuth(['superadmin', 'admin']), (req: AuthedRequest, res) => {
    const investorId = Number(req.params.id);
    const { txType, amount, note } = req.body as {
      txType: 'deposit' | 'profit' | 'withdrawal';
      amount: number;
      note?: string;
    };
    const inv = db.prepare('SELECT * FROM investors WHERE id = ?').get(investorId) as
      | { id: number; investor_code: string; full_name: string; invested_amount: number; total_profit_earned: number; profit_withdrawn: number }
      | undefined;

    if (!inv || !amount || amount <= 0) {
      res.status(400).json({ error: 'সঠিক বিনিয়োগকারী ও টাকার পরিমাণ দিন।' });
      return;
    }

    const txDate = new Date().toISOString().slice(0, 10);
    db.prepare(`
      INSERT INTO investor_transactions (investor_id, tx_type, amount, note, tx_date, recorded_by)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(inv.id, txType, Number(amount), note?.trim() || '', txDate, req.auth!.fullName);

    if (txType === 'deposit') {
      db.prepare('UPDATE investors SET invested_amount = invested_amount + ? WHERE id = ?').run(Number(amount), inv.id);
    } else if (txType === 'profit') {
      db.prepare('UPDATE investors SET total_profit_earned = total_profit_earned + ? WHERE id = ?').run(
        Number(amount),
        inv.id
      );
    } else if (txType === 'withdrawal') {
      db.prepare('UPDATE investors SET profit_withdrawn = profit_withdrawn + ? WHERE id = ?').run(
        Number(amount),
        inv.id
      );
    }

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'INVESTOR_TRANSACTION',
      entityType: 'investor',
      entityId: inv.investor_code,
      details: `${inv.full_name} এর হিসাবে ${txType} বাবদ ৳${amount} এন্ট্রি করা হয়েছে।`,
    });

    res.status(201).json({ ok: true });
  });

  // Admin: Bulk Import Parsed Bijoy/PDF/CSV Ledger Rows
  app.post('/api/admin/import-ledger', requireAuth(['superadmin', 'admin', 'staff']), (req: AuthedRequest, res) => {
    const { rows } = req.body as {
      rows: Array<{
        memberNo?: string;
        name: string;
        phone?: string;
        address?: string;
        principalAmount?: number;
        totalPayable?: number;
        paidAmount?: number;
        totalInstallments?: number;
        paidInstallments?: number;
        frequency?: string;
      }>;
    };

    if (!Array.isArray(rows) || rows.length === 0) {
      res.status(400).json({ error: 'ইম্পোর্ট করার জন্য কোনো ডেটা পাওয়া যায়নি।' });
      return;
    }

    let importedMembers = 0;
    let importedLoans = 0;
    const today = new Date().toISOString().slice(0, 10);

    for (const row of rows) {
      if (!row.name || !row.name.trim()) continue;
      const memberNo = row.memberNo?.trim() ? row.memberNo.trim().toUpperCase() : generateMemberNo();
      let memberRow = db.prepare('SELECT id FROM members WHERE UPPER(member_no) = UPPER(?)').get(memberNo) as
        | { id: number }
        | undefined;

      if (!memberRow) {
        const mRes = db
          .prepare(`
            INSERT INTO members (member_no, name, phone, address, status, joined_at, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            memberNo,
            row.name.trim(),
            row.phone?.trim() || '01700000000',
            row.address?.trim() || '',
            'active',
            today,
            `import:${req.auth!.email || req.auth!.username}`
          );
        memberRow = { id: Number(mRes.lastInsertRowid) };
        importedMembers++;
      }

      const principal = Number(row.principalAmount || 0);
      if (principal > 0) {
        const totalPayable = Number(row.totalPayable || Math.round(principal * 1.12));
        const paidAmount = Number(row.paidAmount || 0);
        const totalInst = Math.max(1, Number(row.totalInstallments || 40));
        const paidInst = Math.min(totalInst, Number(row.paidInstallments || 0));
        const instAmount = Math.ceil(totalPayable / totalInst);
        const status = paidAmount >= totalPayable ? 'closed' : 'active';
        const loanCode = generateLoanCode();

        db.prepare(`
          INSERT INTO loans (
            member_id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
            total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date, status, purpose
          ) VALUES (?, ?, ?, 12, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'পিডিএফ/বিজয় হিসাব থেকে ইম্পোর্ট')
        `).run(
          memberRow.id,
          loanCode,
          principal,
          totalPayable,
          instAmount,
          totalInst,
          paidInst,
          paidAmount,
          row.frequency || 'weekly',
          today,
          addDays(today, 7),
          status
        );
        importedLoans++;
      }
    }

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'BULK_IMPORT_LEDGER',
      entityType: 'ledger',
      entityId: 'PDF-BIJOY-IMPORT',
      details: `${importedMembers} জন সদস্য ও ${importedLoans}টি ঋণ হিসাব বিজয়/পিডিএফ লেজার থেকে ইম্পোর্ট করা হয়েছে।`,
    });

    res.status(201).json({ importedMembers, importedLoans });
  });

  // Audit Logs (Visible to all Admin/Staff/Viewer/Superadmin for full transparency)
  app.get('/api/admin/audit-logs', requireAuth(['superadmin', 'admin', 'staff', 'viewer']), (req, res) => {
    const limit = Math.min(200, Number(req.query.limit || 80));
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?').all(limit);
    res.json(logs);
  });

  // Superadmin: Manage Team Users & Role Permissions
  app.get('/api/admin/users', requireAuth(['superadmin']), (_req, res) => {
    const users = db
      .prepare('SELECT id, email, username, phone, full_name, role, photo_url, permissions_json, is_active, created_at FROM users ORDER BY id ASC')
      .all();
    res.json(users);
  });

  app.post('/api/admin/users', requireAuth(['superadmin']), (req: AuthedRequest, res) => {
    const { fullName, email, username, phone, password, role, permissions } = req.body as {
      fullName: string;
      email?: string;
      username?: string;
      phone?: string;
      password: string;
      role: 'superadmin' | 'admin' | 'staff' | 'viewer' | 'investor';
      permissions?: Record<string, boolean>;
    };

    if (!fullName?.trim() || (!email?.trim() && !username?.trim()) || !password || password.length < 6) {
      res.status(400).json({ error: 'নাম, ইমেইল বা ইউজারনেম এবং কমপক্ষে ৬ অক্ষরের পাসওয়ার্ড দিন।' });
      return;
    }

    const hashed = hashPassword(password);
    try {
      const r = db
        .prepare(`
          INSERT INTO users (email, username, phone, password_hash, full_name, role, permissions_json, is_active)
          VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        `)
        .run(
          email?.trim() || null,
          username?.trim()?.toLowerCase() || null,
          phone?.trim() || null,
          hashed,
          fullName.trim(),
          role || 'staff',
          JSON.stringify(permissions || {})
        );

      logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'CREATE_USER',
        entityType: 'user',
        entityId: String(r.lastInsertRowid),
        details: `নতুন ${role} অ্যাকাউন্ট (${fullName.trim()} / ${email || username}) তৈরি করা হয়েছে।`,
      });

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch {
      res.status(409).json({ error: 'এই ইমেইল বা ইউজারনেম ইতিমধ্যেই বিদ্যমান।' });
    }
  });

  app.patch('/api/admin/users/:id', requireAuth(['superadmin']), (req: AuthedRequest, res) => {
    const targetId = Number(req.params.id);
    const { role, isActive, permissions } = req.body as {
      role?: string;
      isActive?: number;
      permissions?: Record<string, boolean>;
    };

    const target = db.prepare('SELECT id, email, full_name, role, is_active FROM users WHERE id = ?').get(targetId) as
      | { id: number; email: string | null; full_name: string; role: string; is_active: number }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
      return;
    }
    if (target.email?.toLowerCase() === SUPERADMIN_EMAIL && (role !== 'superadmin' || isActive === 0)) {
      res.status(400).json({ error: 'প্রধান সুপার এডমিন অ্যাকাউন্ট নিষ্ক্রিয় বা রোল পরিবর্তন করা যাবে না।' });
      return;
    }

    db.prepare('UPDATE users SET role = COALESCE(?, role), is_active = COALESCE(?, is_active), permissions_json = COALESCE(?, permissions_json) WHERE id = ?').run(
      role ?? null,
      isActive !== undefined ? isActive : null,
      permissions ? JSON.stringify(permissions) : null,
      targetId
    );

    logAudit({
      actorEmail: req.auth!.email || req.auth!.username,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'UPDATE_USER_ACCESS',
      entityType: 'user',
      entityId: String(targetId),
      details: `${target.full_name} এর এক্সেস রোল (${target.role} → ${role || target.role}) ও স্ট্যাটাস হালনাগাদ করা হয়েছে।`,
    });

    res.json({ ok: true });
  });

  // Superadmin IT & Read-Only SQL Console
  app.post('/api/superadmin/sql', requireAuth(['superadmin']), (req: AuthedRequest, res) => {
    const { query } = req.body as { query?: string };
    if (!query || !query.trim()) {
      res.status(400).json({ error: 'এসকিউএল (SQL) কোয়েরি লিখুন।' });
      return;
    }

    const cleaned = query.trim().replace(/;+$/, '');
    if (cleaned.includes(';')) {
      res.status(400).json({ error: 'নিরাপত্তার জন্য একবারে একটি মাত্র সিলেক্ট কোয়েরি চালানো যাবে।' });
      return;
    }
    const upper = cleaned.toUpperCase();
    const allowedStart =
      upper.startsWith('SELECT') || upper.startsWith('WITH') || upper.startsWith('PRAGMA') || upper.startsWith('EXPLAIN');
    const forbiddenKeywords = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|REINDEX)\b/i;

    if (!allowedStart || forbiddenKeywords.test(cleaned)) {
      res.status(403).json({ error: 'এসকিউএল কনসোলে শুধুমাত্র রিড-অনলি (SELECT / PRAGMA) কোয়েরি অনুমোদিত।' });
      return;
    }

    try {
      const roDb = new DatabaseSync(DB_PATH, { readOnly: true });
      const rows = roDb.prepare(cleaned).all() as Array<Record<string, unknown>>;
      roDb.close();

      logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'SQL_CONSOLE_QUERY',
        entityType: 'database',
        entityId: 'SQLITE',
        details: `সুপার এডমিন এসকিউএল কনসোলে কোয়েরি চালিয়েছেন (${rows.length}টি সারি)।`,
      });

      res.json({ rows: rows.slice(0, 200), totalRows: rows.length });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'SQL execution error' });
    }
  });

  // Superadmin: Full Database Schema + Supabase Migration DDL + JSON Backup
  app.get('/api/superadmin/it-info', requireAuth(['superadmin']), (_req, res) => {
    const tables = db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ name: string; sql: string }>;

    const counts: Record<string, number> = {};
    for (const t of tables) {
      const r = db.prepare(`SELECT COUNT(*) as c FROM "${t.name.replace(/"/g, '')}"`).get() as { c: number };
      counts[t.name] = r.c;
    }

    const supabaseDdl = `-- সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প — PostgreSQL / Supabase Migration DDL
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
  joined_at DATE NOT NULL DEFAULT CURRENT_DATE
);

CREATE TABLE IF NOT EXISTS loans (
  id BIGSERIAL PRIMARY KEY,
  member_id BIGINT REFERENCES members(id) ON DELETE CASCADE,
  loan_code TEXT UNIQUE NOT NULL,
  principal_amount NUMERIC NOT NULL,
  interest_rate NUMERIC NOT NULL DEFAULT 12,
  total_payable NUMERIC NOT NULL,
  installment_amount NUMERIC NOT NULL,
  total_installments INTEGER NOT NULL,
  paid_installments INTEGER NOT NULL DEFAULT 0,
  paid_amount NUMERIC NOT NULL DEFAULT 0,
  frequency TEXT NOT NULL DEFAULT 'weekly',
  start_date DATE NOT NULL,
  next_due_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  purpose TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS installments (
  id BIGSERIAL PRIMARY KEY,
  loan_id BIGINT REFERENCES loans(id) ON DELETE CASCADE,
  member_id BIGINT REFERENCES members(id) ON DELETE CASCADE,
  installment_no INTEGER NOT NULL,
  amount NUMERIC NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payment_method TEXT NOT NULL DEFAULT 'cash',
  trx_id TEXT DEFAULT '',
  collected_by TEXT NOT NULL,
  receipt_no TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS investors (
  id BIGSERIAL PRIMARY KEY,
  investor_code TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  photo_url TEXT DEFAULT '',
  invested_amount NUMERIC NOT NULL DEFAULT 0,
  share_percent NUMERIC NOT NULL DEFAULT 0,
  total_profit_earned NUMERIC NOT NULL DEFAULT 0,
  profit_withdrawn NUMERIC NOT NULL DEFAULT 0,
  joined_at DATE NOT NULL DEFAULT CURRENT_DATE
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
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`;

    res.json({
      tables: tables.map((t) => ({ name: t.name, sql: t.sql, count: counts[t.name] || 0 })),
      supabaseUrl: process.env.VITE_SUPABASE_URL || 'https://emlqdupekpnckvslphws.supabase.co',
      supabaseDdl,
      nodeVersion: process.version,
      dbPath: 'data/surjodoy.db',
    });
  });

  app.get('/api/superadmin/backup', requireAuth(['superadmin']), (_req, res) => {
    const members = db.prepare('SELECT * FROM members').all();
    const loans = db.prepare('SELECT * FROM loans').all();
    const installments = db.prepare('SELECT * FROM installments').all();
    const investors = db.prepare('SELECT * FROM investors').all();
    const investorTransactions = db.prepare('SELECT * FROM investor_transactions').all();
    const otherLedger = db.prepare('SELECT * FROM other_ledger').all();
    const paymentRequests = db.prepare('SELECT * FROM payment_requests').all();
    const auditLogs = db.prepare('SELECT * FROM audit_logs').all();
    res.json({
      exportedAt: new Date().toISOString(),
      project: 'সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প',
      members,
      loans,
      installments,
      investors,
      investorTransactions,
      otherLedger,
      paymentRequests,
      auditLogs,
    });
  });

  // Vite Middleware (dev) or Static Dist (prod)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Surjodoy Microfinance Server running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
