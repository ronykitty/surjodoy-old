import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  DB_PATH,
  IS_POSTGRES,
  IS_VERCEL,
  POSTGRES_CONFIG_REASON,
  POSTGRES_CONFIG_VALID,
  POSTGRES_HOST,
  POSTGRES_SOURCE_VAR,
  dbAll,
  dbGet,
  dbInsert,
  dbRun,
  getDbTablesInfo,
  hashPassword,
  initDatabase,
  loadPdfSeed,
  logAudit,
  runReadOnlySql,
  verifyPassword,
} from './db.ts';
import { DEFAULT_SITE_CONTENT, type SiteContent } from './siteContent.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto
    .createHash('sha256')
    .update(
      process.env.POSTGRES_URL ||
        process.env.DATABASE_URL ||
        process.env.VITE_SUPABASE_URL ||
        process.env.VERCEL_PROJECT_ID ||
        process.cwd()
    )
    .digest('hex');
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

function wrap(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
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
  return wrap(async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const session = token ? verifyToken(token) : null;
    if (!session) {
      res.status(401).json({ error: 'অননুমোদিত প্রবেশ। অনুগ্রহ করে সাইন-ইন করুন।' });
      return;
    }

    const dbUser = await dbGet<{
      id: number;
      role: string;
      is_active: number;
      email: string | null;
      username: string | null;
      full_name: string;
    }>('SELECT id, role, is_active, email, username, full_name FROM users WHERE id = ?', [session.userId]);

    if (!dbUser || Number(dbUser.is_active) !== 1) {
      res.status(403).json({ error: 'আপনার অ্যাকাউন্টটি নিষ্ক্রিয় করা হয়েছে।' });
      return;
    }

    req.auth = {
      userId: Number(dbUser.id),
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
  });
}

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr || Date.now());
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

async function recomputeLoanAndMemberTotals(loanId: number): Promise<{
  paidAmount: number;
  paidInstallments: number;
  status: string;
}> {
  const loan = await dbGet<{
    id: number;
    member_id: number;
    total_payable: number;
    total_installments: number;
    status: string;
  }>('SELECT id, member_id, total_payable, total_installments, status FROM loans WHERE id = ?', [loanId]);

  if (!loan) return { paidAmount: 0, paidInstallments: 0, status: 'active' };

  const stats = await dbGet<{ cnt: string | number; total: string | number }>(
    'SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total FROM installments WHERE loan_id = ?',
    [loanId]
  );
  const exactPaid = Number(stats?.total || 0);
  const exactCount = Math.min(Number(loan.total_installments || 12), Number(stats?.cnt || 0));
  const nextStatus = exactPaid >= Number(loan.total_payable) ? 'closed' : loan.status === 'overdue' ? 'overdue' : 'active';

  await dbRun('UPDATE loans SET paid_amount = ?, paid_installments = ?, status = ? WHERE id = ?', [
    exactPaid,
    exactCount,
    nextStatus,
    loanId,
  ]);

  const openLoansRow = await dbGet<{ cnt: string | number }>(
    "SELECT COUNT(*) as cnt FROM loans WHERE member_id = ? AND status != 'closed'",
    [loan.member_id]
  );
  const hasOpen = Number(openLoansRow?.cnt || 0) > 0;
  await dbRun('UPDATE members SET status = ? WHERE id = ?', [hasOpen ? 'active' : 'completed', loan.member_id]);

  return { paidAmount: exactPaid, paidInstallments: exactCount, status: nextStatus };
}

async function generateMemberNo(): Promise<string> {
  const row = await dbGet<{ maxId: string | number | null }>('SELECT MAX(id) as maxId FROM members');
  const nextNum = 1001 + Number(row?.maxId || 0);
  return `SRJ-${nextNum}`;
}

async function generateLoanCode(): Promise<string> {
  const row = await dbGet<{ maxId: string | number | null }>('SELECT MAX(id) as maxId FROM loans');
  const year = new Date().getFullYear();
  const nextNum = Number(row?.maxId || 0) + 1;
  return `LN-${year}-${String(nextNum).padStart(3, '0')}`;
}

async function notifyWhatsAppIfConfigured(memberId: number | null, phone: string, message: string): Promise<void> {
  await dbRun(
    `INSERT INTO notifications (member_id, channel, recipient_phone, message, status)
     VALUES (?, 'whatsapp', ?, ?, ?)`,
    [memberId, phone, message, process.env.WHATSAPP_WEBHOOK_URL ? 'dispatched' : 'ready_link']
  );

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

function normalizeLoanRow(l: Record<string, unknown>) {
  return {
    ...l,
    id: Number(l.id),
    member_id: Number(l.member_id),
    principal_amount: Number(l.principal_amount || 0),
    interest_rate: Number(l.interest_rate || 0),
    total_payable: Number(l.total_payable || 0),
    installment_amount: Number(l.installment_amount || 0),
    total_installments: Number(l.total_installments || 0),
    paid_installments: Number(l.paid_installments || 0),
    paid_amount: Number(l.paid_amount || 0),
  };
}

function normalizeInstallmentRow(i: Record<string, unknown>) {
  return {
    ...i,
    id: Number(i.id),
    loan_id: Number(i.loan_id),
    member_id: Number(i.member_id),
    installment_no: Number(i.installment_no || 0),
    amount: Number(i.amount || 0),
  };
}

function normalizeInvestorRow(inv: Record<string, unknown>) {
  return {
    ...inv,
    id: Number(inv.id),
    user_id: inv.user_id !== null && inv.user_id !== undefined ? Number(inv.user_id) : null,
    initial_capital: Number(inv.initial_capital || 0),
    monthly_savings: Number(inv.monthly_savings || 0),
    invested_amount: Number(inv.invested_amount || 0),
    share_percent: Number(inv.share_percent || 0),
    total_profit_earned: Number(inv.total_profit_earned || 0),
    profit_withdrawn: Number(inv.profit_withdrawn || 0),
  };
}

function normalizeInvestorTxRow(t: Record<string, unknown>) {
  return {
    ...t,
    id: Number(t.id),
    investor_id: Number(t.investor_id),
    amount: Number(t.amount || 0),
  };
}

function computeSeedBaselines() {
  const seed = loadPdfSeed();
  const seedMeta = seed?.meta;
  const baseCapital = Number(seedMeta?.totalCapital ?? 1361000);
  const baseDisbursed = seed?.loans?.length
    ? seed.loans.reduce((s, l) => s + Number(l.principal || 0), 0)
    : 6195000;
  const baseCollected = seed?.loans?.length
    ? seed.loans.reduce((s, l) => s + Number(l.totalPaid || 0), 0)
    : 4888500;
  const baseOtherIncome = Number(seedMeta?.otherIncomeTotal ?? 40500);
  const baseOtherExpense = Number(seedMeta?.otherExpenseTotal ?? 41550);
  const baseCashBalance = Number(seedMeta?.currentBalance ?? 5650);
  const baseExpectedCollection = Number(seedMeta?.nextMonthExpectedCollection ?? 372000);
  const baseCompletedProfitNote = Number(seedMeta?.completedProfitNote ?? 247500);
  const baseClosedProfit = seed?.loans?.length
    ? seed.loans
        .filter((l) => l.status === 'closed')
        .reduce((s, l) => s + (Number(l.totalPayable || 0) - Number(l.principal || 0)), 0)
    : 499000;

  return {
    seedMeta,
    baseCapital,
    baseDisbursed,
    baseCollected,
    baseOtherIncome,
    baseOtherExpense,
    baseCashBalance,
    baseExpectedCollection,
    baseNextDue: 370000,
    baseCompletedProfitNote,
    baseClosedProfit,
  };
}

export function createApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '8mb' }));

  // Ensure DB schema & seed exist before any /api route (critical for Vercel serverless cold starts)
  app.use(
    '/api',
    wrap(async (req, _res, next) => {
      if (req.path === '/health') {
        next();
        return;
      }
      await initDatabase();
      next();
    })
  );

  // Health Check
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'surjodoy-microfinance',
      dbEngine: IS_POSTGRES ? 'postgres' : 'sqlite',
      hasPostgresEnv: IS_POSTGRES,
      postgresSourceVar: POSTGRES_SOURCE_VAR || null,
      postgresHost: POSTGRES_HOST || null,
      postgresConfigValid: POSTGRES_CONFIG_VALID,
      postgresConfigReason: POSTGRES_CONFIG_REASON || null,
      isVercel: IS_VERCEL,
      timestamp: new Date().toISOString(),
    });
  });

  // Auth Status (Direct login only — zero setup/superadmin disclosure)
  app.get(
    '/api/auth/status',
    wrap(async (_req, res) => {
      res.json({
        needsInitialAdminSetup: false,
        hasEnvPasscode: false,
        supabaseUrl: process.env.VITE_SUPABASE_URL || 'https://emlqdupekpnckvslphws.supabase.co',
        dbEngine: IS_POSTGRES ? 'postgres' : 'sqlite',
        isVercel: IS_VERCEL,
      });
    })
  );

  // Disabled self-setup endpoint (direct login only)
  app.post('/api/auth/claim-superadmin', (_req, res) => {
    res.status(403).json({ error: 'সরাসরি ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন।' });
  });

  // Authenticated Password Change
  app.post(
    '/api/auth/change-password',
    requireAuth(),
    wrap(async (req: AuthedRequest, res) => {
      const { currentPassword, newPassword } = req.body as {
        currentPassword?: string;
        newPassword?: string;
      };
      if (!currentPassword || !newPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'বর্তমান পাসওয়ার্ড এবং কমপক্ষে ৬ অক্ষরের নতুন পাসওয়ার্ড দিন।' });
        return;
      }

      const dbUser = await dbGet<{ id: number; password_hash: string | null }>(
        'SELECT id, password_hash FROM users WHERE id = ?',
        [req.auth!.userId]
      );
      if (!dbUser) {
        res.status(404).json({ error: 'ব্যবহারকারী পাওয়া যায়নি।' });
        return;
      }

      const validCurrent = dbUser.password_hash ? verifyPassword(currentPassword, dbUser.password_hash) : false;
      if (!validCurrent) {
        res.status(401).json({ error: 'বর্তমান পাসওয়ার্ড সঠিক নয়।' });
        return;
      }

      await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [
        hashPassword(newPassword),
        dbUser.id,
      ]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'CHANGE_PASSWORD',
        entityType: 'user',
        entityId: String(dbUser.id),
        details: `${req.auth!.fullName} নিজের পাসওয়ার্ড পরিবর্তন করেছেন।`,
      });

      res.json({ ok: true, message: 'পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে।' });
    })
  );

  // Login (Email / Username / Phone + Password)
  app.post(
    '/api/auth/login',
    wrap(async (req, res) => {
      const { identifier, password } = req.body as { identifier?: string; password?: string };
      if (!identifier || !password) {
        res.status(400).json({ error: 'ইমেইল/ইউজারনেম/ফোন এবং পাসওয়ার্ড দিন।' });
        return;
      }

      const cleanId = identifier.trim();
      const user = await dbGet<{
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
      }>(
        `SELECT id, email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active
         FROM users
         WHERE LOWER(COALESCE(email, '')) = LOWER(?) OR LOWER(COALESCE(username, '')) = LOWER(?) OR phone = ?`,
        [cleanId, cleanId, cleanId]
      );

      if (!user) {
        res.status(401).json({ error: 'সঠিক ইউজার তথ্য বা পাসওয়ার্ড পাওয়া যায়নি।' });
        return;
      }
      if (Number(user.is_active) !== 1) {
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
        userId: Number(user.id),
        email: user.email || '',
        username: user.username || '',
        role: user.role,
        fullName: user.full_name,
      });

      res.json({
        token,
        user: {
          id: Number(user.id),
          email: user.email || '',
          username: user.username || '',
          phone: user.phone || '',
          role: user.role,
          fullName: user.full_name,
          photoUrl: user.photo_url || '',
          permissions: JSON.parse(user.permissions_json || '{}'),
        },
      });
    })
  );

  // Member Self-Registration (Phone + Name + Password)
  app.post(
    '/api/auth/register-member',
    wrap(async (req, res) => {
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
      const existingUser = await dbGet<{ id: number }>(
        `SELECT id FROM users WHERE phone = ? OR (email IS NOT NULL AND email != '' AND LOWER(email) = LOWER(?))`,
        [cleanPhone, email?.trim() || '__none__']
      );

      if (existingUser) {
        res.status(409).json({ error: 'এই মোবাইল নম্বর বা ইমেইলে ইতিমধ্যেই অ্যাকাউন্ট রয়েছে।' });
        return;
      }

      let member = await dbGet<{ id: number; member_no: string; name: string }>(
        'SELECT id, member_no, name FROM members WHERE phone = ?',
        [cleanPhone]
      );

      if (!member) {
        const memberNo = await generateMemberNo();
        const insertedId = await dbInsert(
          `INSERT INTO members (member_no, name, phone, email, address, occupation, status, joined_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, 'active', ?, 'self-register')`,
          [
            memberNo,
            name.trim(),
            cleanPhone,
            email?.trim() || '',
            address?.trim() || '',
            occupation?.trim() || '',
            new Date().toISOString().slice(0, 10),
          ]
        );
        member = { id: insertedId, member_no: memberNo, name: name.trim() };
      }

      const hashed = hashPassword(password);
      const userId = await dbInsert(
        `INSERT INTO users (email, username, phone, password_hash, full_name, role, permissions_json, is_active)
         VALUES (?, ?, ?, ?, ?, 'member', '{}', 1)`,
        [email?.trim() || null, member.member_no.toLowerCase(), cleanPhone, hashed, member.name]
      );

      await logAudit({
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
    })
  );

  // Existing Customer Self-Activation (by Member No / Loan Code + Registered Phone + Password)
  app.post(
    '/api/auth/activate-member',
    wrap(async (req, res) => {
      const { lookup, phone, password } = req.body as {
        lookup?: string;
        phone?: string;
        password?: string;
      };

      if (!lookup?.trim() || !phone?.trim() || !password || password.length < 4) {
        res.status(400).json({
          error: 'সদস্য নং বা ঋণ কোড, নিবন্ধিত মোবাইল নম্বর এবং কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড দিন।',
        });
        return;
      }

      const cleanLookup = lookup.trim();
      const cleanPhoneDigits = phone.replace(/\D/g, '');
      const last11 = cleanPhoneDigits.slice(-11);

      let member = await dbGet<{
        id: number;
        member_no: string;
        name: string;
        phone: string;
        email: string;
        photo_url: string;
      }>(
        `SELECT id, member_no, name, phone, email, photo_url
         FROM members
         WHERE UPPER(member_no) = UPPER(?) OR phone = ?
         LIMIT 1`,
        [cleanLookup, cleanLookup]
      );

      if (!member) {
        member = await dbGet<{
          id: number;
          member_no: string;
          name: string;
          phone: string;
          email: string;
          photo_url: string;
        }>(
          `SELECT m.id, m.member_no, m.name, m.phone, m.email, m.photo_url
           FROM members m
           JOIN loans l ON l.member_id = m.id
           WHERE UPPER(l.loan_code) = UPPER(?)
           LIMIT 1`,
          [cleanLookup]
        );
      }

      if (!member) {
        res.status(404).json({ error: 'এই সদস্য নং বা ঋণ কোডের কোনো গ্রাহক পাওয়া যায়নি।' });
        return;
      }

      const storedDigits = (member.phone || '').replace(/\D/g, '');
      if (storedDigits && last11 && storedDigits.slice(-11) !== last11) {
        res.status(403).json({
          error: 'প্রদত্ত মোবাইল নম্বরটি আমাদের রেকর্ডের সাথে মিলছে না। অফিসে যোগাযোগ করুন।',
        });
        return;
      }

      const existingUser = await dbGet<{ id: number; role: string }>(
        `SELECT id, role FROM users
         WHERE LOWER(COALESCE(username, '')) = LOWER(?) OR (phone IS NOT NULL AND phone = ?)
         LIMIT 1`,
        [member.member_no, member.phone]
      );

      if (existingUser && existingUser.role !== 'member') {
        res.status(409).json({ error: 'এই নম্বরটি অন্য অ্যাকাউন্টের সাথে যুক্ত।' });
        return;
      }

      const hashed = hashPassword(password);
      let userId: number;
      if (existingUser) {
        userId = Number(existingUser.id);
        await dbRun('UPDATE users SET password_hash = ?, full_name = ?, photo_url = ?, is_active = 1 WHERE id = ?', [
          hashed,
          member.name,
          member.photo_url || '',
          userId,
        ]);
      } else {
        userId = await dbInsert(
          `INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
           VALUES (?, ?, ?, ?, ?, 'member', ?, '{}', 1)`,
          [
            member.email || null,
            member.member_no.toLowerCase(),
            member.phone || phone.trim(),
            hashed,
            member.name,
            member.photo_url || '',
          ]
        );
      }

      await logAudit({
        actorEmail: member.phone || member.member_no,
        actorName: member.name,
        actorRole: 'member',
        action: 'MEMBER_PORTAL_ACTIVATE',
        entityType: 'member',
        entityId: member.member_no,
        details: `গ্রাহক ${member.name} (${member.member_no}) অনলাইন প্রোফাইল সক্রিয় করেছেন।`,
      });

      const token = signToken({
        userId,
        email: member.email || '',
        username: member.member_no.toLowerCase(),
        role: 'member',
        fullName: member.name,
      });

      res.status(200).json({
        token,
        user: {
          id: userId,
          email: member.email || '',
          username: member.member_no.toLowerCase(),
          phone: member.phone || phone.trim(),
          role: 'member',
          fullName: member.name,
          photoUrl: member.photo_url || '',
        },
      });
    })
  );

  // Current Authenticated User
  app.get(
    '/api/auth/me',
    requireAuth(),
    wrap(async (req: AuthedRequest, res) => {
      const u = await dbGet<{
        id: number;
        email: string | null;
        username: string | null;
        phone: string | null;
        full_name: string;
        role: string;
        photo_url: string;
        permissions_json: string;
      }>('SELECT id, email, username, phone, full_name, role, photo_url, permissions_json FROM users WHERE id = ?', [
        req.auth!.userId,
      ]);

      if (!u) {
        res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
        return;
      }
      res.json({
        id: Number(u.id),
        email: u.email || '',
        username: u.username || '',
        phone: u.phone || '',
        fullName: u.full_name,
        role: u.role,
        photoUrl: u.photo_url || '',
        permissions: JSON.parse(u.permissions_json || '{}'),
      });
    })
  );

  // Public Summary Stats
  app.get(
    '/api/public/summary',
    wrap(async (_req, res) => {
      const memberCountRow = await dbGet<{ c: string | number }>('SELECT COUNT(*) as c FROM members');
      const loanStats = await dbGet<{
        totalDisbursed: string | number;
        totalCollected: string | number;
        totalOutstanding: string | number;
        totalLoans: string | number;
      }>(
        `SELECT
           COALESCE(SUM(principal_amount), 0) as "totalDisbursed",
           COALESCE(SUM(paid_amount), 0) as "totalCollected",
           COALESCE(SUM(total_payable - paid_amount), 0) as "totalOutstanding",
           COUNT(*) as "totalLoans"
         FROM loans`
      );
      const investorRow = await dbGet<{ totalCapital: string | number; totalProfitWithdrawn: string | number }>(
        'SELECT COALESCE(SUM(invested_amount), 0) as "totalCapital", COALESCE(SUM(profit_withdrawn), 0) as "totalProfitWithdrawn" FROM investors'
      );
      const otherRow = await dbGet<{ otherIncome: string | number; otherExpense: string | number }>(
        `SELECT
          (SELECT COALESCE(SUM(amount), 0) FROM other_ledger WHERE entry_type = 'income') as "otherIncome",
          (SELECT COALESCE(SUM(amount), 0) FROM other_ledger WHERE entry_type = 'expense') as "otherExpense"`
      );

      const b = computeSeedBaselines();
      const totalDisbursed = Number(loanStats?.totalDisbursed || 0);
      const totalCollected = Number(loanStats?.totalCollected || 0);
      const investorCapital = Number(investorRow?.totalCapital || 0);
      const profitWithdrawn = Number(investorRow?.totalProfitWithdrawn || 0);
      const otherIncome = Number(otherRow?.otherIncome || 0);
      const otherExpense = Number(otherRow?.otherExpense || 0);

      const currentBalance =
        b.baseCashBalance +
        (investorCapital - b.baseCapital) +
        (totalCollected - b.baseCollected) +
        (otherIncome - b.baseOtherIncome) -
        (totalDisbursed - b.baseDisbursed) -
        (otherExpense - b.baseOtherExpense) -
        profitWithdrawn;

      res.json({
        memberCount: Number(memberCountRow?.c || 0),
        totalDisbursed,
        totalCollected,
        totalOutstanding: Number(loanStats?.totalOutstanding || 0),
        totalLoans: Number(loanStats?.totalLoans || 0),
        investorCapital,
        currentBalance,
      });
    })
  );

  // Public Member & Kisti Lookup by Loan ID, Member ID, Phone, or Name
  app.get(
    '/api/public/track',
    wrap(async (req, res) => {
      const q = String(req.query.q || '').trim();
      if (!q) {
        res.status(400).json({ error: 'সদস্য নম্বর (SRJ-001), ঋণ আইডি (J1/25) অথবা মোবাইল নম্বর লিখুন।' });
        return;
      }

      const memberSelect = `
        SELECT m.id, m.member_no, m.name, m.phone, m.address, m.occupation, m.photo_url, m.status, m.joined_at
        FROM members m
      `;

      type MemberTrackRow = {
        id: number;
        member_no: string;
        name: string;
        phone: string;
        address: string;
        occupation: string;
        photo_url: string;
        status: string;
        joined_at: string;
      };

      let member = await dbGet<MemberTrackRow>(
        `${memberSelect} WHERE UPPER(m.member_no) = UPPER(?) OR m.phone = ? LIMIT 1`,
        [q, q]
      );

      if (!member) {
        member = await dbGet<MemberTrackRow>(
          `${memberSelect}
           JOIN loans l ON l.member_id = m.id
           WHERE UPPER(l.loan_code) = UPPER(?)
           LIMIT 1`,
          [q]
        );
      }

      if (!member && q.length >= 3) {
        const likeQ = `%${q}%`;
        member = await dbGet<MemberTrackRow>(
          `${memberSelect}
           LEFT JOIN loans l ON l.member_id = m.id
           WHERE m.phone LIKE ? OR UPPER(m.name) LIKE UPPER(?) OR UPPER(l.loan_code) LIKE UPPER(?)
           LIMIT 1`,
          [likeQ, likeQ, likeQ]
        );
      }

      if (!member) {
        res.status(404).json({ error: 'এই নম্বর, ঋণ আইডি বা নামে কোনো তথ্য পাওয়া যায়নি।' });
        return;
      }

      const loans = await dbAll(
        `SELECT id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
                total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date, status, purpose, notes
         FROM loans
         WHERE member_id = ?
         ORDER BY id DESC`,
        [member.id]
      );

      const installments = await dbAll(
        `SELECT i.id, i.loan_id, i.installment_no, i.amount, i.paid_at, i.payment_method, i.trx_id, i.receipt_no, i.notes, l.loan_code
         FROM installments i
         JOIN loans l ON l.id = i.loan_id
         WHERE i.member_id = ?
         ORDER BY i.id DESC
         LIMIT 60`,
        [member.id]
      );

      const pendingRequests = await dbAll(
        `SELECT id, loan_id, amount, method, sender_phone, trx_id, status, created_at
         FROM payment_requests
         WHERE member_id = ?
         ORDER BY id DESC
         LIMIT 10`,
        [member.id]
      );

      res.json({ member, loans, installments, pendingRequests });
    })
  );

  // Public Editable Site Content (CMS)
  app.get(
    '/api/public/site-content',
    wrap(async (_req, res) => {
      const row = await dbGet<{ value_json: string }>("SELECT value_json FROM site_settings WHERE key = 'site_content'");
      if (!row) {
        res.json(DEFAULT_SITE_CONTENT);
        return;
      }
      try {
        const parsed = JSON.parse(row.value_json) as Partial<SiteContent>;
        res.json({
          ...DEFAULT_SITE_CONTENT,
          ...parsed,
          about: { ...DEFAULT_SITE_CONTENT.about, ...(parsed.about || {}) },
          whatWeDo: { ...DEFAULT_SITE_CONTENT.whatWeDo, ...(parsed.whatWeDo || {}) },
          whereWeWork: { ...DEFAULT_SITE_CONTENT.whereWeWork, ...(parsed.whereWeWork || {}) },
          contact: { ...DEFAULT_SITE_CONTENT.contact, ...(parsed.contact || {}) },
        });
      } catch {
        res.json(DEFAULT_SITE_CONTENT);
      }
    })
  );

  // Public Contact Inquiry Submission
  app.post(
    '/api/public/contact',
    wrap(async (req, res) => {
      const { name, phone, subject, message } = req.body as {
        name?: string;
        phone?: string;
        subject?: string;
        message?: string;
      };
      if (!name?.trim() || !phone?.trim() || !message?.trim()) {
        res.status(400).json({ error: 'আপনার নাম, মোবাইল নম্বর এবং বার্তা লিখুন।' });
        return;
      }

      const summary = `[যোগাযোগ বার্তা] নাম: ${name.trim()}, মোবাইল: ${phone.trim()}${
        subject?.trim() ? `, বিষয়: ${subject.trim()}` : ''
      } — ${message.trim()}`;

      await dbRun(
        `INSERT INTO notifications (member_id, channel, recipient_phone, message, status)
         VALUES (NULL, 'contact_form', ?, ?, 'received')`,
        [phone.trim(), summary]
      );

      await logAudit({
        actorEmail: phone.trim(),
        actorName: name.trim(),
        actorRole: 'visitor',
        action: 'PUBLIC_CONTACT_INQUIRY',
        entityType: 'contact',
        entityId: phone.trim(),
        details: summary,
      });

      res.status(201).json({
        message: 'আপনার বার্তা সফলভাবে পাঠানো হয়েছে। আমাদের প্রতিনিধি শীঘ্রই যোগাযোগ করবেন।',
      });
    })
  );

  // Admin: Update Editable Site Content (CMS)
  app.put(
    '/api/admin/site-content',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const incoming = req.body as Partial<SiteContent>;
      if (!incoming || typeof incoming !== 'object') {
        res.status(400).json({ error: 'সঠিক সাইট কন্টেন্ট তথ্য প্রদান করুন।' });
        return;
      }

      const merged: SiteContent = {
        ...DEFAULT_SITE_CONTENT,
        ...incoming,
        about: { ...DEFAULT_SITE_CONTENT.about, ...(incoming.about || {}) },
        whatWeDo: { ...DEFAULT_SITE_CONTENT.whatWeDo, ...(incoming.whatWeDo || {}) },
        whereWeWork: { ...DEFAULT_SITE_CONTENT.whereWeWork, ...(incoming.whereWeWork || {}) },
        contact: { ...DEFAULT_SITE_CONTENT.contact, ...(incoming.contact || {}) },
      };

      const existing = await dbGet<{ key: string }>("SELECT key FROM site_settings WHERE key = 'site_content'");
      const jsonStr = JSON.stringify(merged);
      const actor = req.auth!.email || req.auth!.username || req.auth!.fullName;
      if (existing) {
        await dbRun(
          `UPDATE site_settings SET value_json = ?, updated_by = ?, updated_at = ? WHERE key = 'site_content'`,
          [jsonStr, actor, new Date().toISOString()]
        );
      } else {
        await dbRun(
          `INSERT INTO site_settings (key, value_json, updated_by, updated_at) VALUES ('site_content', ?, ?, ?)`,
          [jsonStr, actor, new Date().toISOString()]
        );
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'UPDATE_SITE_CONTENT',
        entityType: 'site_settings',
        entityId: 'site_content',
        details: `${req.auth!.fullName} হোমপেজ স্লাইডার ও ওয়েবসাইটের লেখা হালনাগাদ করেছেন।`,
      });

      res.json({ ok: true, content: merged });
    })
  );

  // Public Online Payment Request Submission
  app.post(
    '/api/public/payment-request',
    wrap(async (req, res) => {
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

      const loan = await dbGet<{ id: number; member_id: number; loan_code: string }>(
        'SELECT id, member_id, loan_code FROM loans WHERE id = ? AND member_id = ?',
        [loanId, memberId]
      );
      if (!loan) {
        res.status(404).json({ error: 'সংশ্লিষ্ট ঋণ অ্যাকাউন্ট পাওয়া যায়নি।' });
        return;
      }

      const insertedId = await dbInsert(
        `INSERT INTO payment_requests (member_id, loan_id, amount, method, sender_phone, trx_id, notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [memberId, loanId, Number(amount), method, senderPhone.trim(), trxId.trim().toUpperCase(), notes?.trim() || '']
      );

      await logAudit({
        actorEmail: senderPhone.trim(),
        actorName: 'অনলাইন গ্রাহক',
        actorRole: 'member',
        action: 'PAYMENT_REQUEST_SUBMITTED',
        entityType: 'payment_request',
        entityId: String(insertedId),
        details: `${loan.loan_code} এর বিপরীতে ৳${amount} (${method.toUpperCase()}, TrxID: ${trxId.trim().toUpperCase()}) পেমেন্ট অনুরোধ জমা হয়েছে।`,
      });

      res.status(201).json({
        id: insertedId,
        message: 'আপনার পেমেন্ট অনুরোধটি সফলভাবে জমা হয়েছে। এডমিন অনুমোদনের পর কিস্তি আপডেট হবে।',
      });
    })
  );

  // Authenticated Member Dashboard
  app.get(
    '/api/member/dashboard',
    requireAuth(['member', 'superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
      const u = await dbGet<{
        phone: string | null;
        email: string | null;
        username: string | null;
        full_name: string;
        photo_url: string;
      }>('SELECT phone, email, username, full_name, photo_url FROM users WHERE id = ?', [req.auth!.userId]);

      const member = await dbGet<Record<string, unknown>>(
        `SELECT * FROM members
         WHERE UPPER(member_no) = UPPER(?)
            OR (phone != '' AND phone = ?)
            OR (email != '' AND LOWER(email) = LOWER(?))
         LIMIT 1`,
        [u?.username || '__none__', u?.phone || '__none__', u?.email || '__none__']
      );

      if (!member) {
        res.json({ member: null, loans: [], installments: [], paymentRequests: [] });
        return;
      }

      const loans = await dbAll<Record<string, unknown>>(
        'SELECT * FROM loans WHERE member_id = ? ORDER BY id DESC',
        [member.id]
      );
      const installments = await dbAll(
        `SELECT i.*, l.loan_code FROM installments i
         JOIN loans l ON l.id = i.loan_id
         WHERE i.member_id = ?
         ORDER BY i.paid_at DESC, i.id DESC`,
        [member.id]
      );
      const paymentRequests = await dbAll(
        'SELECT * FROM payment_requests WHERE member_id = ? ORDER BY id DESC',
        [member.id]
      );

      const totalPrincipal = loans.reduce((s, l) => s + Number(l.principal_amount || 0), 0);
      const totalPayable = loans.reduce((s, l) => s + Number(l.total_payable || 0), 0);
      const totalPaid = loans.reduce((s, l) => s + Number(l.paid_amount || 0), 0);

      res.json({
        member,
        loans,
        installments,
        paymentRequests,
        summary: {
          loanCount: loans.length,
          activeCount: loans.filter((l) => l.status === 'active').length,
          closedCount: loans.filter((l) => l.status === 'closed').length,
          overdueCount: loans.filter((l) => l.status === 'overdue').length,
          totalPrincipal,
          totalPayable,
          totalPaid,
          totalDue: Math.max(0, totalPayable - totalPaid),
        },
      });
    })
  );

  // Update Own Profile (Member or Investor or Staff)
  app.patch(
    '/api/member/profile',
    requireAuth(),
    wrap(async (req: AuthedRequest, res) => {
      const { email, phone, photoUrl, fullName, address, occupation } = req.body as {
        email?: string;
        phone?: string;
        photoUrl?: string;
        fullName?: string;
        address?: string;
        occupation?: string;
      };

      const current = await dbGet<{
        id: number;
        email: string | null;
        username: string | null;
        phone: string | null;
        photo_url: string;
        full_name: string;
        role: string;
      }>('SELECT id, email, username, phone, photo_url, full_name, role FROM users WHERE id = ?', [req.auth!.userId]);

      if (!current) {
        res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
        return;
      }

      const nextEmail = email !== undefined ? email.trim() : current.email;
      const nextPhone = phone !== undefined ? phone.trim() : current.phone;
      const nextPhoto = photoUrl !== undefined ? photoUrl.trim() : current.photo_url;
      const nextName = fullName !== undefined && fullName.trim() ? fullName.trim() : current.full_name;

      await dbRun('UPDATE users SET email = ?, phone = ?, photo_url = ?, full_name = ? WHERE id = ?', [
        nextEmail || null,
        nextPhone || null,
        nextPhoto || '',
        nextName,
        current.id,
      ]);

      if (current.role === 'investor') {
        await dbRun('UPDATE investors SET email = ?, phone = ?, photo_url = ?, full_name = ? WHERE user_id = ?', [
          nextEmail || '',
          nextPhone || '',
          nextPhoto || '',
          nextName,
          current.id,
        ]);
      }

      if (current.role === 'member' || current.phone || current.username) {
        await dbRun(
          `UPDATE members
           SET email = ?,
               phone = COALESCE(NULLIF(?, ''), phone),
               photo_url = ?,
               name = COALESCE(NULLIF(?, ''), name),
               address = COALESCE(NULLIF(?, ''), address),
               occupation = COALESCE(NULLIF(?, ''), occupation)
           WHERE UPPER(member_no) = UPPER(?) OR (phone != '' AND phone = ?)`,
          [
            nextEmail || '',
            nextPhone || '',
            nextPhoto || '',
            nextName || '',
            address?.trim() || '',
            occupation?.trim() || '',
            current.username || '__none__',
            current.phone || '__none__',
          ]
        );
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: nextName,
        actorRole: req.auth!.role,
        action: 'PROFILE_UPDATE',
        entityType: 'user',
        entityId: String(current.id),
        details: `${nextName} নিজের প্রোফাইল (ইমেইল/ফোন/ছবি) হালনাগাদ করেছেন।`,
      });

      res.json({ ok: true, email: nextEmail || '', phone: nextPhone || '', photoUrl: nextPhoto || '', fullName: nextName });
    })
  );

  // Investor Portal Dashboard
  app.get(
    '/api/investor/dashboard',
    requireAuth(['investor', 'superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const investor = await dbGet<Record<string, unknown>>(
        `SELECT * FROM investors WHERE user_id = ? OR LOWER(COALESCE(email, '')) = LOWER(?) LIMIT 1`,
        [req.auth!.userId, req.auth!.email || '__none__']
      );

      if (!investor) {
        res.status(404).json({ error: 'বিনিয়োগকারী প্রোফাইল পাওয়া যায়নি।' });
        return;
      }

      const transactions = await dbAll(
        'SELECT * FROM investor_transactions WHERE investor_id = ? ORDER BY id DESC',
        [investor.id]
      );

      const rawFund = await dbGet<Record<string, string | number>>(
        `SELECT
          (SELECT COALESCE(SUM(invested_amount), 0) FROM investors) as "totalPoolCapital",
          (SELECT COALESCE(SUM(principal_amount), 0) FROM loans) as "totalDisbursed",
          (SELECT COALESCE(SUM(paid_amount), 0) FROM loans) as "totalCollected"`
      );

      const fundSummary = {
        totalPoolCapital: Number(rawFund?.totalPoolCapital || 0),
        totalDisbursed: Number(rawFund?.totalDisbursed || 0),
        totalCollected: Number(rawFund?.totalCollected || 0),
      };

      res.json({ investor, transactions, fundSummary });
    })
  );

  // Admin Overview & Chart Analytics
  app.get(
    '/api/admin/overview',
    requireAuth(['superadmin', 'admin', 'staff', 'viewer']),
    wrap(async (_req, res) => {
      const rawSummary = await dbGet<Record<string, string | number>>(
        `SELECT
          (SELECT COUNT(*) FROM members) as "totalMembers",
          (SELECT COUNT(*) FROM members WHERE status = 'active') as "activeMembers",
          (SELECT COUNT(*) FROM members WHERE status = 'overdue') as "overdueMembers",
          (SELECT COUNT(*) FROM loans) as "totalLoans",
          (SELECT COUNT(*) FROM loans WHERE status = 'active') as "activeLoans",
          (SELECT COUNT(*) FROM loans WHERE status = 'overdue') as "overdueLoans",
          (SELECT COUNT(*) FROM loans WHERE status = 'closed') as "closedLoans",
          (SELECT COALESCE(SUM(principal_amount), 0) FROM loans) as "totalDisbursed",
          (SELECT COALESCE(SUM(total_payable - principal_amount), 0) FROM loans) as "totalProfit",
          (SELECT COALESCE(SUM(total_payable), 0) FROM loans) as "totalPayable",
          (SELECT COALESCE(SUM(paid_amount), 0) FROM loans) as "totalCollected",
          (SELECT COALESCE(SUM(total_payable - paid_amount), 0) FROM loans WHERE status != 'closed') as "totalDue",
          (SELECT COALESCE(SUM(initial_capital), 0) FROM investors) as "initialCapital",
          (SELECT COALESCE(SUM(monthly_savings), 0) FROM investors) as "totalSavings",
          (SELECT COALESCE(SUM(invested_amount), 0) FROM investors) as "totalInvestorCapital",
          (SELECT COALESCE(SUM(profit_withdrawn), 0) FROM investors) as "totalProfitWithdrawn",
          (SELECT COALESCE(SUM(amount), 0) FROM other_ledger WHERE entry_type = 'income') as "otherIncomeTotal",
          (SELECT COALESCE(SUM(amount), 0) FROM other_ledger WHERE entry_type = 'expense') as "otherExpenseTotal",
          (SELECT COALESCE(SUM(total_payable - principal_amount), 0) FROM loans WHERE status = 'closed') as "closedLoansProfit",
          (SELECT COALESCE(SUM(
            CASE
              WHEN (total_payable - paid_amount) < ROUND(total_payable * 1.0 / CASE WHEN total_installments > 12 THEN total_installments ELSE 12 END)
              THEN (total_payable - paid_amount)
              ELSE ROUND(total_payable * 1.0 / CASE WHEN total_installments > 12 THEN total_installments ELSE 12 END)
            END
          ), 0) FROM loans WHERE status != 'closed' AND total_payable > paid_amount) as "liveNextDue",
          (SELECT COUNT(*) FROM payment_requests WHERE status = 'pending') as "pendingPayments"`
      );

      const summary: Record<string, number> = {};
      for (const [k, v] of Object.entries(rawSummary || {})) {
        summary[k] = Number(v || 0);
      }

      const recentInstallmentsRaw = await dbAll<Record<string, unknown>>(
        `SELECT i.*, m.name as member_name, m.member_no, m.phone as member_phone, m.photo_url as member_photo, l.loan_code
         FROM installments i
         JOIN members m ON m.id = i.member_id
         JOIN loans l ON l.id = i.loan_id
         ORDER BY i.paid_at DESC, i.id DESC
         LIMIT 12`
      );
      const recentInstallments = recentInstallmentsRaw.map(normalizeInstallmentRow);

      const pendingRequestsRaw = await dbAll<Record<string, unknown>>(
        `SELECT pr.*, m.name as member_name, m.member_no, m.phone as member_phone, l.loan_code
         FROM payment_requests pr
         JOIN members m ON m.id = pr.member_id
         JOIN loans l ON l.id = pr.loan_id
         ORDER BY CASE WHEN pr.status = 'pending' THEN 0 ELSE 1 END, pr.id DESC`
      );
      const pendingRequests = pendingRequestsRaw.map((pr) => ({
        ...pr,
        id: Number(pr.id),
        member_id: Number(pr.member_id),
        loan_id: Number(pr.loan_id),
        amount: Number(pr.amount || 0),
      }));

      const collectedByMonth = await dbAll<{ ym: string; total: string | number }>(
        `SELECT substr(paid_at, 1, 7) as ym, COALESCE(SUM(amount), 0) as total
         FROM installments
         WHERE length(paid_at) >= 7
         GROUP BY substr(paid_at, 1, 7)`
      );

      const disbursedByMonth = await dbAll<{ ym: string; total: string | number }>(
        `SELECT substr(start_date, 1, 7) as ym, COALESCE(SUM(principal_amount), 0) as total
         FROM loans
         WHERE length(start_date) >= 7
         GROUP BY substr(start_date, 1, 7)`
      );

      const cMap = new Map(collectedByMonth.map((r) => [r.ym, Number(r.total || 0)]));
      const dMap = new Map(disbursedByMonth.map((r) => [r.ym, Number(r.total || 0)]));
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

      // Dynamic Cash-in-Hand & Forecast Calculations anchored to official PDF snapshot
      const b = computeSeedBaselines();
      const rawNetCashFlow =
        summary.totalInvestorCapital +
        summary.totalCollected +
        summary.otherIncomeTotal -
        summary.totalDisbursed -
        summary.otherExpenseTotal -
        (summary.totalProfitWithdrawn || 0);

      const baselineCashAdjustment =
        b.baseCashBalance -
        (b.baseCapital + b.baseCollected + b.baseOtherIncome - b.baseDisbursed - b.baseOtherExpense);

      const currentBalance = rawNetCashFlow + baselineCashAdjustment;
      const nextMonthExpectedCollection = Math.max(
        0,
        b.baseExpectedCollection + ((summary.liveNextDue || 0) - b.baseNextDue)
      );
      const nextMonthEstimatedRisk = Math.round(nextMonthExpectedCollection * 0.2);
      const nextMonthLoanableAmount = currentBalance + nextMonthExpectedCollection - nextMonthEstimatedRisk;
      const completedProfitNote = Math.max(
        0,
        b.baseCompletedProfitNote + ((summary.closedLoansProfit || 0) - b.baseClosedProfit)
      );

      const forecast = {
        currentBalance,
        rawNetCashFlow,
        baselineCashAdjustment,
        completedProfitNote,
        nextMonthExpectedCollection,
        nextMonthEstimatedRisk,
        nextMonthLoanableAmount,
        pdfReportedCollected: b.seedMeta?.pdfReportedCollected ?? 4884500,
        pdfReportedDue: b.seedMeta?.pdfReportedDue ?? 2549500,
      };

      const todayIso = new Date().toISOString().slice(0, 10);
      const sevenDaysAgoIso = addDays(todayIso, -7);
      const thisMonthPrefix = todayIso.slice(0, 7);

      const rawPeriod = await dbGet<Record<string, string | number>>(
        `SELECT
          (SELECT COALESCE(SUM(amount), 0) FROM installments WHERE substr(paid_at, 1, 10) = ?) as "todayCollected",
          (SELECT COALESCE(SUM(amount), 0) FROM installments WHERE substr(paid_at, 1, 10) >= ?) as "last7DaysCollected",
          (SELECT COALESCE(SUM(amount), 0) FROM installments WHERE substr(paid_at, 1, 7) = ?) as "thisMonthCollected",
          (SELECT COALESCE(SUM(principal_amount), 0) FROM loans WHERE substr(start_date, 1, 10) = ?) as "todayDisbursed",
          (SELECT COALESCE(SUM(principal_amount), 0) FROM loans WHERE substr(start_date, 1, 10) >= ?) as "last7DaysDisbursed",
          (SELECT COALESCE(SUM(principal_amount), 0) FROM loans WHERE substr(start_date, 1, 7) = ?) as "thisMonthDisbursed"`,
        [todayIso, sevenDaysAgoIso, thisMonthPrefix, todayIso, sevenDaysAgoIso, thisMonthPrefix]
      );

      const collectorRows = await dbAll<{
        collected_by: string;
        installment_count: string | number;
        total_collected: string | number;
      }>(
        `SELECT collected_by, COUNT(*) as installment_count, COALESCE(SUM(amount), 0) as total_collected
         FROM installments
         GROUP BY collected_by
         ORDER BY total_collected DESC
         LIMIT 8`
      );

      const paymentMethodRows = await dbAll<{
        payment_method: string;
        cnt: string | number;
        total: string | number;
      }>(
        `SELECT payment_method, COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total
         FROM installments
         GROUP BY payment_method
         ORDER BY total DESC`
      );

      const otherLedgerRows = await dbAll<{
        entry_month: string;
        entry_type: 'income' | 'expense';
        total: string | number;
        min_serial: string | number;
      }>(
        `SELECT entry_month, entry_type, COALESCE(SUM(amount), 0) as total, COALESCE(MIN(serial_no), 9999) as min_serial
         FROM other_ledger
         GROUP BY entry_month, entry_type
         ORDER BY min_serial ASC`
      );

      const ledgerMonthMap = new Map<string, { month: string; income: number; expense: number; order: number }>();
      for (const r of otherLedgerRows) {
        const key = (r.entry_month || 'অন্যান্য').trim();
        const cur = ledgerMonthMap.get(key) || { month: key, income: 0, expense: 0, order: Number(r.min_serial || 9999) };
        if (r.entry_type === 'income') cur.income += Number(r.total || 0);
        else cur.expense += Number(r.total || 0);
        cur.order = Math.min(cur.order, Number(r.min_serial || 9999));
        ledgerMonthMap.set(key, cur);
      }
      const otherLedgerMonthlySeries = Array.from(ledgerMonthMap.values())
        .sort((a, b2) => a.order - b2.order)
        .slice(-12)
        .map(({ month, income, expense }) => ({ month, income, expense }));

      const rawInstSum = await dbGet<{ total: string | number }>(
        'SELECT COALESCE(SUM(amount), 0) as total FROM installments'
      );
      const installmentCollectedTotal = Number(rawInstSum?.total || 0);

      const mismatchRows = await dbAll<{
        loan_id: number;
        loan_code: string;
        member_id: number;
        member_no: string;
        member_name: string;
        paid_amount: string | number;
        inst_sum: string | number;
      }>(
        `SELECT l.id as loan_id, l.loan_code, l.member_id, m.member_no, m.name as member_name,
                l.paid_amount, COALESCE(SUM(i.amount), 0) as inst_sum
         FROM loans l
         JOIN members m ON m.id = l.member_id
         LEFT JOIN installments i ON i.loan_id = l.id
         GROUP BY l.id, l.loan_code, l.member_id, m.member_no, m.name, l.paid_amount
         HAVING ABS(l.paid_amount - COALESCE(SUM(i.amount), 0)) > 0`
      );

      res.json({
        summary: {
          ...summary,
          ...forecast,
          installmentCollectedTotal,
          todayCollected: Number(rawPeriod?.todayCollected || 0),
          last7DaysCollected: Number(rawPeriod?.last7DaysCollected || 0),
          thisMonthCollected: Number(rawPeriod?.thisMonthCollected || 0),
          todayDisbursed: Number(rawPeriod?.todayDisbursed || 0),
          last7DaysDisbursed: Number(rawPeriod?.last7DaysDisbursed || 0),
          thisMonthDisbursed: Number(rawPeriod?.thisMonthDisbursed || 0),
        },
        reconciliationIssues: mismatchRows.map((r) => ({
          loanId: Number(r.loan_id),
          loanCode: r.loan_code,
          memberId: Number(r.member_id),
          memberNo: r.member_no,
          memberName: r.member_name,
          loanPaidAmount: Number(r.paid_amount || 0),
          installmentsSum: Number(r.inst_sum || 0),
          diff: Number(r.paid_amount || 0) - Number(r.inst_sum || 0),
        })),
        collectorStats: collectorRows.map((c) => ({
          collector: c.collected_by,
          installmentCount: Number(c.installment_count || 0),
          totalCollected: Number(c.total_collected || 0),
        })),
        paymentMethodStats: paymentMethodRows.map((pm) => ({
          method: pm.payment_method || 'cash',
          count: Number(pm.cnt || 0),
          total: Number(pm.total || 0),
        })),
        otherLedgerMonthlySeries,
        recentInstallments,
        pendingRequests,
        monthlySeries,
      });
    })
  );

  // Admin: Other Income, Other Expense, Founder Savings Matrix & Charge Rules
  app.get(
    '/api/admin/other-ledger',
    requireAuth(['superadmin', 'admin', 'staff', 'viewer']),
    wrap(async (_req, res) => {
      const incomeRaw = await dbAll<Record<string, unknown>>(
        "SELECT * FROM other_ledger WHERE entry_type = 'income' ORDER BY serial_no DESC, id DESC"
      );
      const expenseRaw = await dbAll<Record<string, unknown>>(
        "SELECT * FROM other_ledger WHERE entry_type = 'expense' ORDER BY serial_no DESC, id DESC"
      );
      const founderSavRaw = await dbAll<Record<string, unknown>>(
        'SELECT id, month_label as month, faysal, noman, tajul, ikbal, mikail FROM founder_monthly_savings ORDER BY sort_order ASC, id ASC'
      );

      res.json({
        income: incomeRaw.map((r) => ({ ...r, id: Number(r.id), serial_no: Number(r.serial_no || 0), amount: Number(r.amount || 0) })),
        expense: expenseRaw.map((r) => ({ ...r, id: Number(r.id), serial_no: Number(r.serial_no || 0), amount: Number(r.amount || 0) })),
        founderMonthlySavings: founderSavRaw.map((r) => ({
          id: Number(r.id),
          month: String(r.month || ''),
          faysal: Number(r.faysal || 0),
          noman: Number(r.noman || 0),
          tajul: Number(r.tajul || 0),
          ikbal: Number(r.ikbal || 0),
          mikail: Number(r.mikail || 0),
        })),
        loanChargeRules: [
          { range: '১ – ১০,০০০ টাকা', fee: 200 },
          { range: '১১,০০০ – ৩০,০০০ টাকা', fee: 300 },
          { range: '৩১,০০০ – ৫০,০০০ টাকা', fee: 400 },
          { range: '৫১,০০০ – ১,০০,০০০ টাকা', fee: 500 },
        ],
      });
    })
  );

  app.post(
    '/api/admin/other-ledger',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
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

      const maxRow = await dbGet<{ m: string | number }>(
        'SELECT COALESCE(MAX(serial_no), 0) as m FROM other_ledger WHERE entry_type = ?',
        [entryType]
      );
      const maxSerial = Number(maxRow?.m || 0);

      const insertedId = await dbInsert(
        `INSERT INTO other_ledger (entry_type, serial_no, entry_month, description, amount)
         VALUES (?, ?, ?, ?, ?)`,
        [entryType, maxSerial + 1, entryMonth?.trim() || 'নভেম্বর ২০২৬', description.trim(), Number(amount)]
      );

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: entryType === 'income' ? 'ADD_OTHER_INCOME' : 'ADD_OTHER_EXPENSE',
        entityType: 'other_ledger',
        entityId: String(insertedId),
        details: `${entryType === 'income' ? 'অন্যান্য আয়' : 'অন্যান্য ব্যয়'}: ${description.trim()} — ৳${amount} এন্ট্রি করা হয়েছে।`,
      });

      res.status(201).json({ id: insertedId, serialNo: maxSerial + 1 });
    })
  );

  // Mistake Correction: Update or Delete Other Income / Expense entry
  app.patch(
    '/api/admin/other-ledger/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const id = Number(req.params.id);
      const { entryType, entryMonth, description, amount } = req.body as {
        entryType?: 'income' | 'expense';
        entryMonth?: string;
        description?: string;
        amount?: number;
      };
      const existing = await dbGet<{
        id: number;
        entry_type: 'income' | 'expense';
        entry_month: string;
        description: string;
        amount: number;
      }>('SELECT id, entry_type, entry_month, description, amount FROM other_ledger WHERE id = ?', [id]);
      if (!existing) {
        res.status(404).json({ error: 'হিসাবের এন্ট্রি পাওয়া যায়নি।' });
        return;
      }

      const nextType = entryType === 'income' || entryType === 'expense' ? entryType : existing.entry_type;
      const nextMonth = entryMonth !== undefined ? entryMonth.trim() : existing.entry_month;
      const nextDesc = description !== undefined && description.trim() ? description.trim() : existing.description;
      const nextAmt = amount !== undefined && Number(amount) > 0 ? Number(amount) : existing.amount;

      await dbRun('UPDATE other_ledger SET entry_type = ?, entry_month = ?, description = ?, amount = ? WHERE id = ?', [
        nextType,
        nextMonth,
        nextDesc,
        nextAmt,
        id,
      ]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'EDIT_OTHER_LEDGER',
        entityType: 'other_ledger',
        entityId: String(id),
        details: `অন্যান্য হিসাব সংশোধন: "${existing.description}" (৳${existing.amount}) → "${nextDesc}" (৳${nextAmt})।`,
        beforeObj: existing,
        afterObj: { entry_type: nextType, entry_month: nextMonth, description: nextDesc, amount: nextAmt },
      });

      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/other-ledger/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const id = Number(req.params.id);
      const existing = await dbGet<{ id: number; entry_type: string; description: string; amount: number }>(
        'SELECT id, entry_type, description, amount FROM other_ledger WHERE id = ?',
        [id]
      );
      if (!existing) {
        res.status(404).json({ error: 'হিসাবের এন্ট্রি পাওয়া যায়নি।' });
        return;
      }
      await dbRun('DELETE FROM other_ledger WHERE id = ?', [id]);
      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'DELETE_OTHER_LEDGER',
        entityType: 'other_ledger',
        entityId: String(id),
        details: `ভুল এন্ট্রি বাতিল (${existing.entry_type}): "${existing.description}" (৳${existing.amount}) মুছে ফেলা হয়েছে।`,
        beforeObj: existing,
      });
      res.json({ ok: true });
    })
  );

  // Founder Monthly Savings Matrix: Add Month or Edit Existing Month Row & Sync Investor Balances
  app.post(
    '/api/admin/founder-savings',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const { month, faysal, noman, tajul, ikbal, mikail } = req.body as {
        month?: string;
        faysal?: number;
        noman?: number;
        tajul?: number;
        ikbal?: number;
        mikail?: number;
      };
      if (!month?.trim()) {
        res.status(400).json({ error: 'মাসের নাম দিন (যেমন: Dec-26 বা ডিসে-২৬)।' });
        return;
      }
      const cleanMonth = month.trim();
      const vals = {
        faysal: Math.max(0, Number(faysal || 0)),
        noman: Math.max(0, Number(noman || 0)),
        tajul: Math.max(0, Number(tajul || 0)),
        ikbal: Math.max(0, Number(ikbal || 0)),
        mikail: Math.max(0, Number(mikail || 0)),
      };

      const existing = await dbGet<{
        id: number;
        faysal: number;
        noman: number;
        tajul: number;
        ikbal: number;
        mikail: number;
      }>('SELECT id, faysal, noman, tajul, ikbal, mikail FROM founder_monthly_savings WHERE month_label = ?', [
        cleanMonth,
      ]);

      let rowId = existing?.id || 0;
      if (existing) {
        await dbRun(
          `UPDATE founder_monthly_savings
           SET faysal = ?, noman = ?, tajul = ?, ikbal = ?, mikail = ?, updated_at = ?
           WHERE id = ?`,
          [vals.faysal, vals.noman, vals.tajul, vals.ikbal, vals.mikail, new Date().toISOString(), existing.id]
        );
      } else {
        const maxSort = await dbGet<{ m: string | number }>('SELECT COALESCE(MAX(sort_order), 0) as m FROM founder_monthly_savings');
        rowId = await dbInsert(
          `INSERT INTO founder_monthly_savings (month_label, sort_order, faysal, noman, tajul, ikbal, mikail, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [cleanMonth, Number(maxSort?.m || 0) + 1, vals.faysal, vals.noman, vals.tajul, vals.ikbal, vals.mikail, new Date().toISOString()]
        );
      }

      const todayIso = new Date().toISOString().slice(0, 10);
      for (const k of ['faysal', 'noman', 'tajul', 'ikbal', 'mikail'] as const) {
        const prev = Number(existing?.[k] || 0);
        const delta = vals[k] - prev;
        if (delta !== 0) {
          const inv = await dbGet<{ id: number; monthly_savings: number; invested_amount: number }>(
            'SELECT id, monthly_savings, invested_amount FROM investors WHERE LOWER(username) = ? OR LOWER(username) = ?',
            [k, `${k}_founder`]
          );
          if (inv) {
            const nextSav = Math.max(0, Number(inv.monthly_savings || 0) + delta);
            const nextInv = Math.max(0, Number(inv.invested_amount || 0) + delta);
            await dbRun('UPDATE investors SET monthly_savings = ?, invested_amount = ? WHERE id = ?', [
              nextSav,
              nextInv,
              inv.id,
            ]);
            await dbRun(
              `INSERT INTO investor_transactions (investor_id, tx_type, amount, note, tx_date, recorded_by)
               VALUES (?, 'savings', ?, ?, ?, ?)`,
              [inv.id, Math.abs(delta), `${existing ? 'সংশোধিত ' : ''}মাসিক সঞ্চয় (${cleanMonth})`, todayIso, req.auth!.fullName]
            );
          }
        }
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: existing ? 'EDIT_FOUNDER_SAVINGS' : 'ADD_FOUNDER_SAVINGS',
        entityType: 'founder_monthly_savings',
        entityId: cleanMonth,
        details: `${cleanMonth} মাসের উদ্যোক্তা সঞ্চয় জমা হালনাগাদ করা হয়েছে (ফয়সাল ৳${vals.faysal}, নোমান ৳${vals.noman}, তাজুল ৳${vals.tajul}, ইকবাল ৳${vals.ikbal}, মিকাইল ৳${vals.mikail})।`,
      });

      res.status(existing ? 200 : 201).json({ ok: true, id: rowId });
    })
  );

  app.patch(
    '/api/admin/founder-savings/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const id = Number(req.params.id);
      const { month, faysal, noman, tajul, ikbal, mikail } = req.body as {
        month?: string;
        faysal?: number;
        noman?: number;
        tajul?: number;
        ikbal?: number;
        mikail?: number;
      };
      const existing = await dbGet<{
        id: number;
        month_label: string;
        faysal: number;
        noman: number;
        tajul: number;
        ikbal: number;
        mikail: number;
      }>('SELECT * FROM founder_monthly_savings WHERE id = ?', [id]);
      if (!existing) {
        res.status(404).json({ error: 'সঞ্চয়ের সারি পাওয়া যায়নি।' });
        return;
      }

      const nextMonth = month?.trim() || existing.month_label;
      const vals = {
        faysal: faysal !== undefined ? Math.max(0, Number(faysal)) : Number(existing.faysal || 0),
        noman: noman !== undefined ? Math.max(0, Number(noman)) : Number(existing.noman || 0),
        tajul: tajul !== undefined ? Math.max(0, Number(tajul)) : Number(existing.tajul || 0),
        ikbal: ikbal !== undefined ? Math.max(0, Number(ikbal)) : Number(existing.ikbal || 0),
        mikail: mikail !== undefined ? Math.max(0, Number(mikail)) : Number(existing.mikail || 0),
      };

      await dbRun(
        `UPDATE founder_monthly_savings
         SET month_label = ?, faysal = ?, noman = ?, tajul = ?, ikbal = ?, mikail = ?, updated_at = ?
         WHERE id = ?`,
        [nextMonth, vals.faysal, vals.noman, vals.tajul, vals.ikbal, vals.mikail, new Date().toISOString(), id]
      );

      for (const k of ['faysal', 'noman', 'tajul', 'ikbal', 'mikail'] as const) {
        const delta = vals[k] - Number(existing[k] || 0);
        if (delta !== 0) {
          const inv = await dbGet<{ id: number; monthly_savings: number; invested_amount: number }>(
            'SELECT id, monthly_savings, invested_amount FROM investors WHERE LOWER(username) = ? OR LOWER(username) = ?',
            [k, `${k}_founder`]
          );
          if (inv) {
            await dbRun('UPDATE investors SET monthly_savings = ?, invested_amount = ? WHERE id = ?', [
              Math.max(0, Number(inv.monthly_savings || 0) + delta),
              Math.max(0, Number(inv.invested_amount || 0) + delta),
              inv.id,
            ]);
          }
        }
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'EDIT_FOUNDER_SAVINGS',
        entityType: 'founder_monthly_savings',
        entityId: nextMonth,
        details: `${nextMonth} মাসের উদ্যোক্তা সঞ্চয় সংশোধন করা হয়েছে।`,
        beforeObj: existing,
        afterObj: { month_label: nextMonth, ...vals },
      });

      res.json({ ok: true });
    })
  );

  // Admin: List Members with Loans
  app.get(
    '/api/admin/members',
    requireAuth(['superadmin', 'admin', 'staff', 'viewer']),
    wrap(async (_req, res) => {
      const members = await dbAll<Record<string, unknown>>('SELECT * FROM members ORDER BY id ASC');
      const loans = await dbAll<Record<string, unknown>>('SELECT * FROM loans ORDER BY id DESC');
      const installments = await dbAll<Record<string, unknown>>(
        'SELECT * FROM installments ORDER BY paid_at DESC, id DESC LIMIT 10000'
      );

      const loansByMember = new Map<number, Array<Record<string, unknown>>>();
      for (const rawLoan of loans) {
        const l = normalizeLoanRow(rawLoan);
        const mid = l.member_id;
        const arr = loansByMember.get(mid) || [];
        arr.push(l);
        loansByMember.set(mid, arr);
      }

      const instByMember = new Map<number, Array<Record<string, unknown>>>();
      for (const rawInst of installments) {
        const ins = normalizeInstallmentRow(rawInst);
        const mid = ins.member_id;
        const arr = instByMember.get(mid) || [];
        arr.push(ins);
        instByMember.set(mid, arr);
      }

      const result = members.map((m) => {
        const mid = Number(m.id);
        return {
          ...m,
          id: mid,
          loans: loansByMember.get(mid) || [],
          recentInstallments: instByMember.get(mid) || [],
        };
      });
      res.json(result);
    })
  );

  // Admin: Create Member (and optional initial loan)
  app.post(
    '/api/admin/members',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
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

      const assignedNo = memberNo?.trim() ? memberNo.trim().toUpperCase() : await generateMemberNo();
      const existing = await dbGet<{ id: number }>('SELECT id FROM members WHERE UPPER(member_no) = UPPER(?)', [assignedNo]);
      if (existing) {
        res.status(409).json({ error: `সদস্য নং ${assignedNo} ইতিমধ্যেই ব্যবহৃত হয়েছে।` });
        return;
      }

      const joinedAt = new Date().toISOString().slice(0, 10);
      const memberId = await dbInsert(
        `INSERT INTO members (member_no, name, father_or_husband, phone, email, nid, address, occupation, photo_url, status, joined_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
        [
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
          req.auth!.email || req.auth!.username,
        ]
      );

      let createdLoanCode = '';
      if (initialLoan && initialLoan.principalAmount > 0) {
        const principal = Number(initialLoan.principalAmount);
        const rate = Number(initialLoan.interestRate ?? 20);
        const totalPayable = Math.round(principal + (principal * rate) / 100);
        const instCount = Number(initialLoan.totalInstallments || 12);
        const freq = initialLoan.frequency || 'monthly';
        const instAmount = Math.ceil(totalPayable / instCount);
        createdLoanCode = await generateLoanCode();
        const freqDays = freq === 'daily' ? 1 : freq === 'monthly' ? 30 : 7;

        await dbRun(
          `INSERT INTO loans (
             member_id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
             total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date,
             status, purpose, guarantor_name, guarantor_phone
           ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'active', ?, ?, ?)`,
          [
            memberId,
            createdLoanCode,
            principal,
            rate,
            totalPayable,
            instAmount,
            instCount,
            freq,
            joinedAt,
            addDays(joinedAt, freqDays),
            initialLoan.purpose?.trim() || 'ব্যবসায়িক মূলধন',
            initialLoan.guarantorName?.trim() || '',
            initialLoan.guarantorPhone?.trim() || '',
          ]
        );
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'CREATE_MEMBER',
        entityType: 'member',
        entityId: assignedNo,
        details: `নতুন গ্রাহক ${name.trim()} (${assignedNo}) যোগ করা হয়েছে${createdLoanCode ? ` ও ঋণ ${createdLoanCode} ইস্যু হয়েছে` : ''}।`,
      });

      res.status(201).json({ id: memberId, memberNo: assignedNo, loanCode: createdLoanCode });
    })
  );

  // Admin: Issue New Loan to Existing Member
  app.post(
    '/api/admin/members/:id/loans',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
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

      const member = await dbGet<{ id: number; member_no: string; name: string }>(
        'SELECT id, member_no, name FROM members WHERE id = ?',
        [memberId]
      );
      if (!member) {
        res.status(404).json({ error: 'গ্রাহক পাওয়া যায়নি।' });
        return;
      }
      if (!principalAmount || principalAmount <= 0) {
        res.status(400).json({ error: 'সঠিক ঋণের পরিমাণ দিন।' });
        return;
      }

      const principal = Number(principalAmount);
      const rate = Number(interestRate ?? 20);
      const totalPayable = Math.round(principal + (principal * rate) / 100);
      const instCount = Number(totalInstallments || 12);
      const freq = frequency || 'monthly';
      const instAmount = Math.ceil(totalPayable / instCount);
      const loanCode = await generateLoanCode();
      const startDate = new Date().toISOString().slice(0, 10);
      const freqDays = freq === 'daily' ? 1 : freq === 'monthly' ? 30 : 7;

      await dbRun(
        `INSERT INTO loans (
           member_id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
           total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date,
           status, purpose, guarantor_name, guarantor_phone
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, 'active', ?, ?, ?)`,
        [
          memberId,
          loanCode,
          principal,
          rate,
          totalPayable,
          instAmount,
          instCount,
          freq,
          startDate,
          addDays(startDate, freqDays),
          purpose?.trim() || '',
          guarantorName?.trim() || '',
          guarantorPhone?.trim() || '',
        ]
      );

      await dbRun("UPDATE members SET status = 'active' WHERE id = ?", [memberId]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'CREATE_LOAN',
        entityType: 'loan',
        entityId: loanCode,
        details: `${member.name} (${member.member_no}) এর নামে ৳${principal} টাকার নতুন ঋণ (${loanCode}, ${instCount} কিস্তি) অনুমোদন করা হয়েছে।`,
      });

      res.status(201).json({ loanCode, totalPayable, installmentAmount: instAmount });
    })
  );

  // Admin: Update Member Profile Details & Photo
  app.patch(
    '/api/admin/members/:id',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
      const memberId = Number(req.params.id);
      const { name, fatherOrHusband, phone, email, nid, address, occupation, photoUrl } = req.body as {
        name?: string;
        fatherOrHusband?: string;
        phone?: string;
        email?: string;
        nid?: string;
        address?: string;
        occupation?: string;
        photoUrl?: string;
      };

      const existing = await dbGet<{
        id: number;
        member_no: string;
        name: string;
        father_or_husband: string;
        phone: string;
        email: string;
        nid: string;
        address: string;
        occupation: string;
        photo_url: string;
      }>('SELECT * FROM members WHERE id = ?', [memberId]);
      if (!existing) {
        res.status(404).json({ error: 'গ্রাহক পাওয়া যায়নি।' });
        return;
      }

      const nextName = name !== undefined ? name.trim() : existing.name;
      const nextPhone = phone !== undefined ? phone.trim() : existing.phone;
      if (!nextName || !nextPhone) {
        res.status(400).json({ error: 'গ্রাহকের নাম ও মোবাইল নম্বর আবশ্যক।' });
        return;
      }

      const nextFather = fatherOrHusband !== undefined ? fatherOrHusband.trim() : existing.father_or_husband;
      const nextEmail = email !== undefined ? email.trim() : existing.email;
      const nextNid = nid !== undefined ? nid.trim() : existing.nid;
      const nextAddr = address !== undefined ? address.trim() : existing.address;
      const nextOcc = occupation !== undefined ? occupation.trim() : existing.occupation;
      const nextPhoto = photoUrl !== undefined ? photoUrl.trim() : existing.photo_url;

      await dbRun(
        `UPDATE members
         SET name = ?, father_or_husband = ?, phone = ?, email = ?, nid = ?, address = ?, occupation = ?, photo_url = ?
         WHERE id = ?`,
        [nextName, nextFather, nextPhone, nextEmail, nextNid, nextAddr, nextOcc, nextPhoto, memberId]
      );

      await dbRun(
        `UPDATE users
         SET full_name = ?, photo_url = ?, email = COALESCE(NULLIF(?, ''), email), phone = ?
         WHERE role = 'member' AND (LOWER(COALESCE(username, '')) = LOWER(?) OR phone = ?)`,
        [nextName, nextPhoto, nextEmail, nextPhone, existing.member_no, existing.phone]
      );

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'UPDATE_MEMBER_PROFILE',
        entityType: 'member',
        entityId: existing.member_no,
        details: `${nextName} (${existing.member_no}) এর প্রোফাইল তথ্য ও ছবি হালনাগাদ করা হয়েছে।`,
      });

      res.json({ ok: true, photoUrl: nextPhoto });
    })
  );

  // Admin: Generate / Reset Customer Portal Login Credentials
  app.post(
    '/api/admin/members/:id/reset-credentials',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
      const memberId = Number(req.params.id);
      const { customPassword } = req.body as { customPassword?: string };
      const member = await dbGet<{
        id: number;
        member_no: string;
        name: string;
        phone: string;
        email: string;
        photo_url: string;
      }>('SELECT id, member_no, name, phone, email, photo_url FROM members WHERE id = ?', [memberId]);

      if (!member) {
        res.status(404).json({ error: 'গ্রাহক পাওয়া যায়নি।' });
        return;
      }

      const rawPassword = customPassword?.trim() || `SRJ#${Math.floor(100000 + Math.random() * 899999)}`;
      const hashed = hashPassword(rawPassword);

      const existingUser = await dbGet<{ id: number }>(
        `SELECT id FROM users
         WHERE LOWER(COALESCE(username, '')) = LOWER(?) OR (phone IS NOT NULL AND phone = ?)
         LIMIT 1`,
        [member.member_no, member.phone]
      );

      if (existingUser) {
        await dbRun('UPDATE users SET password_hash = ?, full_name = ?, photo_url = ?, is_active = 1 WHERE id = ?', [
          hashed,
          member.name,
          member.photo_url || '',
          existingUser.id,
        ]);
      } else {
        await dbRun(
          `INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
           VALUES (?, ?, ?, ?, ?, 'member', ?, '{}', 1)`,
          [
            member.email || null,
            member.member_no.toLowerCase(),
            member.phone || null,
            hashed,
            member.name,
            member.photo_url || '',
          ]
        );
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'RESET_MEMBER_PASSWORD',
        entityType: 'member',
        entityId: member.member_no,
        details: `গ্রাহক ${member.name} (${member.member_no}) এর অনলাইন লগইন পাসওয়ার্ড তৈরি/রিসেট করা হয়েছে।`,
      });

      res.json({
        memberNo: member.member_no,
        phone: member.phone,
        generatedPassword: rawPassword,
      });
    })
  );

  // Admin: Reconcile/Sync Loan Paid Amount with Actual Installment Records
  app.post(
    '/api/admin/loans/:id/sync-paid',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const loanId = Number(req.params.id);
      const loan = await dbGet<{
        id: number;
        member_id: number;
        loan_code: string;
        total_payable: number;
        total_installments: number;
        paid_amount: number;
      }>('SELECT id, member_id, loan_code, total_payable, total_installments, paid_amount FROM loans WHERE id = ?', [
        loanId,
      ]);
      if (!loan) {
        res.status(404).json({ error: 'ঋণ অ্যাকাউন্ট পাওয়া যায়নি।' });
        return;
      }

      const instStats = await dbGet<{ cnt: string | number; total: string | number }>(
        'SELECT COUNT(*) as cnt, COALESCE(SUM(amount), 0) as total FROM installments WHERE loan_id = ?',
        [loanId]
      );
      const exactPaid = Number(instStats?.total || 0);
      const exactCount = Math.min(Number(loan.total_installments), Number(instStats?.cnt || 0));
      const isClosed = exactPaid >= Number(loan.total_payable);

      await dbRun('UPDATE loans SET paid_amount = ?, paid_installments = ?, status = ? WHERE id = ?', [
        exactPaid,
        exactCount,
        isClosed ? 'closed' : 'active',
        loanId,
      ]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'SYNC_LOAN_PAID',
        entityType: 'loan',
        entityId: loan.loan_code,
        details: `${loan.loan_code} এর মোট আদায় কিস্তি যোগফলের সাথে সমন্বয় করা হয়েছে (৳${loan.paid_amount} → ৳${exactPaid})।`,
      });

      res.json({ ok: true, paidAmount: exactPaid, paidInstallments: exactCount });
    })
  );

  // Mistake Correction: Edit Loan Details & Recompute Payable / Status
  app.patch(
    '/api/admin/loans/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const loanId = Number(req.params.id);
      const { principalAmount, interestRate, totalInstallments, frequency, purpose, notes, nextDueDate, status } =
        req.body as {
          principalAmount?: number;
          interestRate?: number;
          totalInstallments?: number;
          frequency?: 'weekly' | 'monthly' | 'daily';
          purpose?: string;
          notes?: string;
          nextDueDate?: string;
          status?: 'active' | 'closed' | 'overdue';
        };

      const loan = await dbGet<Record<string, unknown>>('SELECT * FROM loans WHERE id = ?', [loanId]);
      if (!loan) {
        res.status(404).json({ error: 'ঋণ অ্যাকাউন্ট পাওয়া যায়নি।' });
        return;
      }

      const nextPrincipal =
        principalAmount !== undefined && Number(principalAmount) > 0
          ? Number(principalAmount)
          : Number(loan.principal_amount);
      const nextRate = interestRate !== undefined ? Number(interestRate) : Number(loan.interest_rate || 20);
      const nextTotalInst =
        totalInstallments !== undefined && Number(totalInstallments) > 0
          ? Number(totalInstallments)
          : Number(loan.total_installments || 12);
      const nextFreq = frequency || String(loan.frequency || 'monthly');
      const nextTotalPayable = Math.round(nextPrincipal + (nextPrincipal * nextRate) / 100);
      const nextInstAmount = Math.ceil(nextTotalPayable / nextTotalInst);
      const paidAmt = Number(loan.paid_amount || 0);
      const nextStatus = status || (paidAmt >= nextTotalPayable ? 'closed' : 'active');
      const nextPurpose = purpose !== undefined ? purpose.trim() : String(loan.purpose || '');
      const nextNotes = notes !== undefined ? notes.trim() : String(loan.notes || '');
      const nextDue = nextDueDate !== undefined && nextDueDate.trim() ? nextDueDate.trim() : String(loan.next_due_date);

      await dbRun(
        `UPDATE loans
         SET principal_amount = ?, interest_rate = ?, total_payable = ?, installment_amount = ?,
             total_installments = ?, frequency = ?, next_due_date = ?, status = ?, purpose = ?, notes = ?
         WHERE id = ?`,
        [
          nextPrincipal,
          nextRate,
          nextTotalPayable,
          nextInstAmount,
          nextTotalInst,
          nextFreq,
          nextDue,
          nextStatus,
          nextPurpose,
          nextNotes,
          loanId,
        ]
      );

      const openLoansRow = await dbGet<{ cnt: string | number }>(
        "SELECT COUNT(*) as cnt FROM loans WHERE member_id = ? AND status != 'closed'",
        [loan.member_id]
      );
      await dbRun('UPDATE members SET status = ? WHERE id = ?', [
        Number(openLoansRow?.cnt || 0) > 0 ? 'active' : 'completed',
        loan.member_id,
      ]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'EDIT_LOAN',
        entityType: 'loan',
        entityId: String(loan.loan_code),
        details: `ঋণ ${loan.loan_code} সংশোধন করা হয়েছে (আসল: ৳${nextPrincipal}, কিস্তি: ${nextTotalInst}টি)।`,
        beforeObj: loan,
        afterObj: {
          principal_amount: nextPrincipal,
          interest_rate: nextRate,
          total_payable: nextTotalPayable,
          total_installments: nextTotalInst,
          status: nextStatus,
        },
      });

      res.json({ ok: true });
    })
  );

  // Mistake Correction: Delete Mistaken Loan
  app.delete(
    '/api/admin/loans/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const loanId = Number(req.params.id);
      const loan = await dbGet<{ id: number; member_id: number; loan_code: string; principal_amount: number }>(
        'SELECT id, member_id, loan_code, principal_amount FROM loans WHERE id = ?',
        [loanId]
      );
      if (!loan) {
        res.status(404).json({ error: 'ঋণ অ্যাকাউন্ট পাওয়া যায়নি।' });
        return;
      }

      await dbRun('DELETE FROM installments WHERE loan_id = ?', [loanId]);
      await dbRun('DELETE FROM payment_requests WHERE loan_id = ?', [loanId]);
      await dbRun('DELETE FROM loans WHERE id = ?', [loanId]);

      const openLoansRow = await dbGet<{ cnt: string | number }>(
        "SELECT COUNT(*) as cnt FROM loans WHERE member_id = ? AND status != 'closed'",
        [loan.member_id]
      );
      await dbRun('UPDATE members SET status = ? WHERE id = ?', [
        Number(openLoansRow?.cnt || 0) > 0 ? 'active' : 'completed',
        loan.member_id,
      ]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'DELETE_LOAN',
        entityType: 'loan',
        entityId: loan.loan_code,
        details: `ভুল এন্ট্রি করা ঋণ ${loan.loan_code} (৳${loan.principal_amount}) মুছে ফেলা হয়েছে।`,
        beforeObj: loan,
      });

      res.json({ ok: true });
    })
  );

  // Admin: Collect Installment (Kisti Adai)
  app.post(
    '/api/admin/installments',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
      const { loanId, amount, paymentMethod, trxId, notes } = req.body as {
        loanId: number;
        amount: number;
        paymentMethod?: string;
        trxId?: string;
        notes?: string;
      };

      const loan = await dbGet<{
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
      }>('SELECT * FROM loans WHERE id = ?', [loanId]);

      if (!loan) {
        res.status(404).json({ error: 'ঋণ অ্যাকাউন্ট পাওয়া যায়নি।' });
        return;
      }
      if (!amount || amount <= 0) {
        res.status(400).json({ error: 'সঠিক টাকার পরিমাণ দিন।' });
        return;
      }

      const member = await dbGet<{ id: number; member_no: string; name: string; phone: string }>(
        'SELECT id, member_no, name, phone FROM members WHERE id = ?',
        [loan.member_id]
      );
      if (!member) {
        res.status(404).json({ error: 'সদস্য পাওয়া যায়নি।' });
        return;
      }

      const newPaidAmount = Number(loan.paid_amount) + Number(amount);
      const kistiSteps = Math.max(1, Math.round(Number(amount) / Number(loan.installment_amount || 1)));
      const newPaidInst = Math.min(Number(loan.total_installments), Number(loan.paid_installments) + kistiSteps);
      const isClosed = newPaidAmount >= Number(loan.total_payable) || newPaidInst >= Number(loan.total_installments);
      const freqDays = loan.frequency === 'daily' ? 1 : loan.frequency === 'monthly' ? 30 : 7;
      const nextDue = isClosed ? loan.next_due_date : addDays(new Date().toISOString().slice(0, 10), freqDays);
      const nextStatus = isClosed ? 'closed' : 'active';
      const receiptNo = `RCP-${Date.now().toString().slice(-6)}-${newPaidInst}`;
      const paidAt = new Date().toISOString();

      await dbRun(
        `INSERT INTO installments (loan_id, member_id, installment_no, amount, paid_at, payment_method, trx_id, collected_by, receipt_no, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          loan.id,
          loan.member_id,
          newPaidInst,
          Number(amount),
          paidAt,
          paymentMethod || 'cash',
          trxId?.trim() || '',
          req.auth!.fullName,
          receiptNo,
          notes?.trim() || `${newPaidInst} নং কিস্তি আদায়`,
        ]
      );

      await dbRun('UPDATE loans SET paid_installments = ?, paid_amount = ?, next_due_date = ?, status = ? WHERE id = ?', [
        newPaidInst,
        newPaidAmount,
        nextDue,
        nextStatus,
        loan.id,
      ]);

      const openLoansRow = await dbGet<{ cnt: string | number }>(
        "SELECT COUNT(*) as cnt FROM loans WHERE member_id = ? AND status != 'closed'",
        [member.id]
      );
      const hasOpenLoan = Number(openLoansRow?.cnt || 0) > 0;
      await dbRun('UPDATE members SET status = ? WHERE id = ?', [hasOpenLoan ? 'active' : 'completed', member.id]);

      const remaining = Math.max(0, Number(loan.total_payable) - newPaidAmount);
      await notifyWhatsAppIfConfigured(
        member.id,
        member.phone,
        `সূর্যোদয় ক্ষুদ্রঋণ: প্রিয় ${member.name} (${member.member_no}), আপনার ${newPaidInst}/${loan.total_installments} তম কিস্তি ৳${amount} জমা হয়েছে। রসিদ: ${receiptNo}, অবশিষ্ট বকেয়া: ৳${remaining}।`
      );

      await logAudit({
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
    })
  );

  // Mistake Correction: Edit or Reverse/Delete Mistaken Installment Entry
  app.patch(
    '/api/admin/installments/:id',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
      const id = Number(req.params.id);
      const { amount, paymentMethod, trxId, paidAt, notes } = req.body as {
        amount?: number;
        paymentMethod?: string;
        trxId?: string;
        paidAt?: string;
        notes?: string;
      };

      const inst = await dbGet<{
        id: number;
        loan_id: number;
        member_id: number;
        amount: number;
        paid_at: string;
        payment_method: string;
        trx_id: string;
        receipt_no: string;
        notes: string;
      }>('SELECT * FROM installments WHERE id = ?', [id]);
      if (!inst) {
        res.status(404).json({ error: 'কিস্তির রসিদ পাওয়া যায়নি।' });
        return;
      }

      const nextAmount = amount !== undefined && Number(amount) > 0 ? Number(amount) : Number(inst.amount);
      const nextMethod = paymentMethod || inst.payment_method;
      const nextTrx = trxId !== undefined ? trxId.trim() : inst.trx_id;
      const nextPaidAt = paidAt !== undefined && paidAt.trim() ? paidAt.trim() : inst.paid_at;
      const nextNotes = notes !== undefined ? notes.trim() : inst.notes;

      await dbRun(
        `UPDATE installments
         SET amount = ?, payment_method = ?, trx_id = ?, paid_at = ?, notes = ?
         WHERE id = ?`,
        [nextAmount, nextMethod, nextTrx, nextPaidAt, nextNotes, id]
      );

      const totals = await recomputeLoanAndMemberTotals(Number(inst.loan_id));

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'EDIT_INSTALLMENT',
        entityType: 'installment',
        entityId: inst.receipt_no,
        details: `রসিদ ${inst.receipt_no} সংশোধন করা হয়েছে (৳${inst.amount} → ৳${nextAmount})।`,
        beforeObj: inst,
        afterObj: { amount: nextAmount, payment_method: nextMethod, paid_at: nextPaidAt },
      });

      res.json({ ok: true, ...totals });
    })
  );

  app.delete(
    '/api/admin/installments/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const id = Number(req.params.id);
      const inst = await dbGet<{
        id: number;
        loan_id: number;
        member_id: number;
        amount: number;
        receipt_no: string;
      }>('SELECT id, loan_id, member_id, amount, receipt_no FROM installments WHERE id = ?', [id]);
      if (!inst) {
        res.status(404).json({ error: 'কিস্তির রসিদ পাওয়া যায়নি।' });
        return;
      }

      await dbRun('DELETE FROM installments WHERE id = ?', [id]);
      const totals = await recomputeLoanAndMemberTotals(Number(inst.loan_id));

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'DELETE_INSTALLMENT',
        entityType: 'installment',
        entityId: inst.receipt_no,
        details: `ভুল এন্ট্রি বাতিল: রসিদ ${inst.receipt_no} (৳${inst.amount}) রিভার্স করে ঋণ ব্যালেন্স সমন্বয় করা হয়েছে।`,
        beforeObj: inst,
      });

      res.json({ ok: true, ...totals });
    })
  );

  // Admin: Approve or Reject Online Payment Request
  app.post(
    '/api/admin/payment-requests/:id/decide',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
      const reqId = Number(req.params.id);
      const { decision } = req.body as { decision?: 'approved' | 'rejected' };
      if (decision !== 'approved' && decision !== 'rejected') {
        res.status(400).json({ error: 'সঠিক সিদ্ধান্ত নির্বাচন করুন।' });
        return;
      }

      const pr = await dbGet<{
        id: number;
        member_id: number;
        loan_id: number;
        amount: number;
        method: string;
        sender_phone: string;
        trx_id: string;
        status: string;
      }>('SELECT * FROM payment_requests WHERE id = ?', [reqId]);

      if (!pr || pr.status !== 'pending') {
        res.status(404).json({ error: 'অপেক্ষমাণ পেমেন্ট অনুরোধ পাওয়া যায়নি।' });
        return;
      }

      const reviewedAt = new Date().toISOString();
      await dbRun('UPDATE payment_requests SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE id = ?', [
        decision,
        req.auth!.fullName,
        reviewedAt,
        pr.id,
      ]);

      if (decision === 'approved') {
        const loan = await dbGet<{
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
        }>('SELECT * FROM loans WHERE id = ?', [pr.loan_id]);

        const member = await dbGet<{ id: number; member_no: string; name: string; phone: string }>(
          'SELECT id, member_no, name, phone FROM members WHERE id = ?',
          [pr.member_id]
        );

        if (loan && member) {
          const newPaidAmount = Number(loan.paid_amount) + Number(pr.amount);
          const kistiSteps = Math.max(1, Math.round(Number(pr.amount) / Number(loan.installment_amount || 1)));
          const newPaidInst = Math.min(Number(loan.total_installments), Number(loan.paid_installments) + kistiSteps);
          const isClosed = newPaidAmount >= Number(loan.total_payable) || newPaidInst >= Number(loan.total_installments);
          const freqDays = loan.frequency === 'daily' ? 1 : loan.frequency === 'monthly' ? 30 : 7;
          const nextDue = isClosed ? loan.next_due_date : addDays(new Date().toISOString().slice(0, 10), freqDays);
          const receiptNo = `ONL-${Date.now().toString().slice(-6)}-${newPaidInst}`;

          await dbRun(
            `INSERT INTO installments (loan_id, member_id, installment_no, amount, paid_at, payment_method, trx_id, collected_by, receipt_no, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              loan.id,
              loan.member_id,
              newPaidInst,
              Number(pr.amount),
              reviewedAt,
              pr.method,
              pr.trx_id,
              `${req.auth!.fullName} (অনলাইন অনুমোদন)`,
              receiptNo,
              `অনলাইন পেমেন্ট অনুমোদিত (${pr.method.toUpperCase()} - ${pr.trx_id})`,
            ]
          );

          await dbRun('UPDATE loans SET paid_installments = ?, paid_amount = ?, next_due_date = ?, status = ? WHERE id = ?', [
            newPaidInst,
            newPaidAmount,
            nextDue,
            isClosed ? 'closed' : 'active',
            loan.id,
          ]);
          const openLoansRow = await dbGet<{ cnt: string | number }>(
            "SELECT COUNT(*) as cnt FROM loans WHERE member_id = ? AND status != 'closed'",
            [member.id]
          );
          const hasOpenLoan = Number(openLoansRow?.cnt || 0) > 0;
          await dbRun('UPDATE members SET status = ? WHERE id = ?', [hasOpenLoan ? 'active' : 'completed', member.id]);

          await notifyWhatsAppIfConfigured(
            member.id,
            member.phone,
            `সূর্যোদয় ক্ষুদ্রঋণ: আপনার অনলাইন পেমেন্ট ৳${pr.amount} (TrxID: ${pr.trx_id}) অনুমোদিত হয়েছে। রসিদ: ${receiptNo}।`
          );
        }
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: decision === 'approved' ? 'APPROVE_PAYMENT' : 'REJECT_PAYMENT',
        entityType: 'payment_request',
        entityId: String(pr.id),
        details: `TrxID ${pr.trx_id} (৳${pr.amount}) পেমেন্ট অনুরোধ ${decision === 'approved' ? 'অনুমোদন' : 'বাতিল'} করা হয়েছে।`,
      });

      res.json({ ok: true, decision });
    })
  );

  // Admin: Investors List & Create & Credential Reset
  app.get(
    '/api/admin/investors',
    requireAuth(['superadmin', 'admin', 'staff', 'viewer']),
    wrap(async (_req, res) => {
      const investors = await dbAll<Record<string, unknown>>(
        'SELECT * FROM investors ORDER BY invested_amount DESC'
      );
      const txs = await dbAll<Record<string, unknown>>('SELECT * FROM investor_transactions ORDER BY id DESC');
      const users = await dbAll<{ id: number; password_hash: string | null }>(
        'SELECT id, password_hash FROM users'
      );
      const userPassMap = new Map(users.map((u) => [Number(u.id), Boolean(u.password_hash)]));

      const enriched = investors.map((rawInv) => {
        const inv = normalizeInvestorRow(rawInv);
        const uid = inv.user_id;
        return {
          ...inv,
          hasPassword: uid ? Boolean(userPassMap.get(uid)) : false,
          transactions: txs
            .map(normalizeInvestorTxRow)
            .filter((t) => t.investor_id === inv.id),
        };
      });
      res.json(enriched);
    })
  );

  app.post(
    '/api/admin/investors',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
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

      const existingUser = await dbGet<{ id: number }>(
        "SELECT id FROM users WHERE LOWER(COALESCE(username, '')) = LOWER(?)",
        [finalUsername]
      );
      if (existingUser) {
        res.status(409).json({ error: `ইউজারনেম ${finalUsername} ইতিমধ্যেই ব্যবহৃত হয়েছে।` });
        return;
      }

      const hashed = hashPassword(rawPassword);
      const userId = await dbInsert(
        `INSERT INTO users (email, username, phone, password_hash, full_name, role, photo_url, permissions_json, is_active)
         VALUES (?, ?, ?, ?, ?, 'investor', ?, '{"investorPortal":true}', 1)`,
        [email?.trim() || null, finalUsername, phone?.trim() || null, hashed, fullName.trim(), photoUrl?.trim() || '']
      );

      const countRow = await dbGet<{ c: string | number }>('SELECT COUNT(*) as c FROM investors');
      const investorCode = `INV-${String(Number(countRow?.c || 0) + 1).padStart(2, '0')}`;
      const joinedAt = new Date().toISOString().slice(0, 10);

      const investorId = await dbInsert(
        `INSERT INTO investors (user_id, investor_code, full_name, username, phone, email, photo_url, invested_amount, share_percent, total_profit_earned, profit_withdrawn, joined_at, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 'active')`,
        [
          userId,
          investorCode,
          fullName.trim(),
          finalUsername,
          phone?.trim() || '',
          email?.trim() || '',
          photoUrl?.trim() || '',
          Number(investedAmount || 0),
          Number(sharePercent || 0),
          joinedAt,
        ]
      );

      if (investedAmount > 0) {
        await dbRun(
          `INSERT INTO investor_transactions (investor_id, tx_type, amount, note, tx_date, recorded_by)
           VALUES (?, 'deposit', ?, 'প্রাথমিক বিনিয়োগ', ?, ?)`,
          [investorId, Number(investedAmount), joinedAt, req.auth!.fullName]
        );
      }

      await logAudit({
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
    })
  );

  // Admin: Generate / Reset Investor Username & Password
  app.post(
    '/api/admin/investors/:id/reset-credentials',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const investorId = Number(req.params.id);
      const { customPassword } = req.body as { customPassword?: string };
      const inv = await dbGet<{
        id: number;
        user_id: number | null;
        full_name: string;
        username: string;
        investor_code: string;
      }>('SELECT * FROM investors WHERE id = ?', [investorId]);

      if (!inv) {
        res.status(404).json({ error: 'বিনিয়োগকারী পাওয়া যায়নি।' });
        return;
      }

      const newPassword = customPassword?.trim() || `SRJ@${Math.floor(100000 + Math.random() * 899999)}`;
      const hashed = hashPassword(newPassword);

      if (inv.user_id) {
        await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [hashed, inv.user_id]);
      } else {
        const uid = await dbInsert(
          `INSERT INTO users (username, password_hash, full_name, role, permissions_json, is_active)
           VALUES (?, ?, ?, 'investor', '{"investorPortal":true}', 1)`,
          [inv.username, hashed, inv.full_name]
        );
        await dbRun('UPDATE investors SET user_id = ? WHERE id = ?', [uid, inv.id]);
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'RESET_INVESTOR_PASSWORD',
        entityType: 'investor',
        entityId: inv.investor_code,
        details: `বিনিয়োগকারী ${inv.full_name} (${inv.username}) এর লগইন পাসওয়ার্ড রিসেট করা হয়েছে।`,
      });

      res.json({ username: inv.username, generatedPassword: newPassword });
    })
  );

  // Admin: Update Investor Profile & Photo
  app.patch(
    '/api/admin/investors/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const investorId = Number(req.params.id);
      const { fullName, fatherName, nid, phone, email, photoUrl } = req.body as {
        fullName?: string;
        fatherName?: string;
        nid?: string;
        phone?: string;
        email?: string;
        photoUrl?: string;
      };

      const inv = await dbGet<{
        id: number;
        user_id: number | null;
        investor_code: string;
        full_name: string;
        father_name: string;
        nid: string;
        phone: string;
        email: string;
        photo_url: string;
      }>('SELECT * FROM investors WHERE id = ?', [investorId]);

      if (!inv) {
        res.status(404).json({ error: 'বিনিয়োগকারী পাওয়া যায়নি।' });
        return;
      }

      const nextName = fullName !== undefined && fullName.trim() ? fullName.trim() : inv.full_name;
      const nextFather = fatherName !== undefined ? fatherName.trim() : inv.father_name || '';
      const nextNid = nid !== undefined ? nid.trim() : inv.nid || '';
      const nextPhone = phone !== undefined ? phone.trim() : inv.phone || '';
      const nextEmail = email !== undefined ? email.trim() : inv.email || '';
      const nextPhoto = photoUrl !== undefined ? photoUrl.trim() : inv.photo_url || '';

      await dbRun(
        `UPDATE investors
         SET full_name = ?, father_name = ?, nid = ?, phone = ?, email = ?, photo_url = ?
         WHERE id = ?`,
        [nextName, nextFather, nextNid, nextPhone, nextEmail, nextPhoto, inv.id]
      );

      if (inv.user_id) {
        await dbRun(
          'UPDATE users SET full_name = ?, phone = ?, email = ?, photo_url = ? WHERE id = ?',
          [nextName, nextPhone || null, nextEmail || null, nextPhoto, inv.user_id]
        );
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'UPDATE_INVESTOR_PROFILE',
        entityType: 'investor',
        entityId: inv.investor_code,
        details: `বিনিয়োগকারী ${nextName} (${inv.investor_code}) এর প্রোফাইল ও ছবি হালনাগাদ করা হয়েছে।`,
      });

      res.json({ ok: true, photoUrl: nextPhoto });
    })
  );

  // Admin: Record Investor Deposit / Monthly Savings / Profit / Withdrawal
  app.post(
    '/api/admin/investors/:id/transactions',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const investorId = Number(req.params.id);
      const { txType, amount, note } = req.body as {
        txType: 'deposit' | 'savings' | 'profit' | 'withdrawal';
        amount: number;
        note?: string;
      };
      const inv = await dbGet<{
        id: number;
        investor_code: string;
        full_name: string;
        initial_capital: number;
        monthly_savings: number;
        invested_amount: number;
        total_profit_earned: number;
        profit_withdrawn: number;
      }>('SELECT * FROM investors WHERE id = ?', [investorId]);

      if (!inv || !amount || amount <= 0) {
        res.status(400).json({ error: 'সঠিক বিনিয়োগকারী ও টাকার পরিমাণ দিন।' });
        return;
      }

      const txDate = new Date().toISOString().slice(0, 10);
      await dbRun(
        `INSERT INTO investor_transactions (investor_id, tx_type, amount, note, tx_date, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [inv.id, txType, Number(amount), note?.trim() || '', txDate, req.auth!.fullName]
      );

      if (txType === 'deposit') {
        await dbRun(
          'UPDATE investors SET initial_capital = initial_capital + ?, invested_amount = invested_amount + ? WHERE id = ?',
          [Number(amount), Number(amount), inv.id]
        );
      } else if (txType === 'savings') {
        await dbRun(
          'UPDATE investors SET monthly_savings = monthly_savings + ?, invested_amount = invested_amount + ? WHERE id = ?',
          [Number(amount), Number(amount), inv.id]
        );
      } else if (txType === 'profit') {
        await dbRun('UPDATE investors SET total_profit_earned = total_profit_earned + ? WHERE id = ?', [
          Number(amount),
          inv.id,
        ]);
      } else if (txType === 'withdrawal') {
        await dbRun('UPDATE investors SET profit_withdrawn = profit_withdrawn + ? WHERE id = ?', [Number(amount), inv.id]);
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'INVESTOR_TRANSACTION',
        entityType: 'investor',
        entityId: inv.investor_code,
        details: `${inv.full_name} এর হিসাবে ${txType === 'savings' ? 'মাসিক সঞ্চয় জমা' : txType} বাবদ ৳${amount} এন্ট্রি করা হয়েছে।`,
      });

      res.status(201).json({ ok: true });
    })
  );

  // Mistake Correction: Edit or Reverse Investor Transaction
  app.patch(
    '/api/admin/investor-transactions/:txId',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const txId = Number(req.params.txId);
      const { txType, amount, note, txDate } = req.body as {
        txType?: 'deposit' | 'savings' | 'profit' | 'withdrawal';
        amount?: number;
        note?: string;
        txDate?: string;
      };

      const tx = await dbGet<{
        id: number;
        investor_id: number;
        tx_type: 'deposit' | 'savings' | 'profit' | 'withdrawal';
        amount: number;
        note: string;
        tx_date: string;
      }>('SELECT * FROM investor_transactions WHERE id = ?', [txId]);
      if (!tx) {
        res.status(404).json({ error: 'লেনদেনের এন্ট্রি পাওয়া যায়নি।' });
        return;
      }

      const inv = await dbGet<{
        id: number;
        investor_code: string;
        full_name: string;
        initial_capital: number;
        monthly_savings: number;
        invested_amount: number;
        total_profit_earned: number;
        profit_withdrawn: number;
      }>('SELECT * FROM investors WHERE id = ?', [tx.investor_id]);
      if (!inv) {
        res.status(404).json({ error: 'বিনিয়োগকারী পাওয়া যায়নি।' });
        return;
      }

      const nextType = txType || tx.tx_type;
      const nextAmt = amount !== undefined && Number(amount) > 0 ? Number(amount) : Number(tx.amount);
      const nextNote = note !== undefined ? note.trim() : tx.note;
      const nextDate = txDate !== undefined && txDate.trim() ? txDate.trim() : tx.tx_date;

      let initCap = Number(inv.initial_capital || 0);
      let sav = Number(inv.monthly_savings || 0);
      let totalInv = Number(inv.invested_amount || 0);
      let profitEarned = Number(inv.total_profit_earned || 0);
      let profitWithdrawn = Number(inv.profit_withdrawn || 0);

      const oldAmt = Number(tx.amount || 0);
      const isOldSavings = tx.tx_type === 'savings' || (tx.tx_type === 'deposit' && (tx.note || '').includes('সঞ্চয়'));
      if (tx.tx_type === 'deposit') {
        totalInv -= oldAmt;
        if (isOldSavings) sav -= oldAmt;
        else initCap -= oldAmt;
      } else if (tx.tx_type === 'savings') {
        totalInv -= oldAmt;
        sav -= oldAmt;
      } else if (tx.tx_type === 'profit') {
        profitEarned -= oldAmt;
      } else if (tx.tx_type === 'withdrawal') {
        profitWithdrawn -= oldAmt;
      }

      const isNewSavings = nextType === 'savings' || (nextType === 'deposit' && nextNote.includes('সঞ্চয়'));
      if (nextType === 'deposit') {
        totalInv += nextAmt;
        if (isNewSavings) sav += nextAmt;
        else initCap += nextAmt;
      } else if (nextType === 'savings') {
        totalInv += nextAmt;
        sav += nextAmt;
      } else if (nextType === 'profit') {
        profitEarned += nextAmt;
      } else if (nextType === 'withdrawal') {
        profitWithdrawn += nextAmt;
      }

      await dbRun(
        'UPDATE investor_transactions SET tx_type = ?, amount = ?, note = ?, tx_date = ? WHERE id = ?',
        [nextType, nextAmt, nextNote, nextDate, txId]
      );
      await dbRun(
        `UPDATE investors
         SET initial_capital = ?, monthly_savings = ?, invested_amount = ?, total_profit_earned = ?, profit_withdrawn = ?
         WHERE id = ?`,
        [
          Math.max(0, initCap),
          Math.max(0, sav),
          Math.max(0, totalInv),
          Math.max(0, profitEarned),
          Math.max(0, profitWithdrawn),
          inv.id,
        ]
      );

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'EDIT_INVESTOR_TX',
        entityType: 'investor',
        entityId: inv.investor_code,
        details: `${inv.full_name} এর লেনদেন সংশোধন (${tx.tx_type}: ৳${oldAmt} → ${nextType}: ৳${nextAmt})।`,
      });

      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/investor-transactions/:txId',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const txId = Number(req.params.txId);
      const tx = await dbGet<{
        id: number;
        investor_id: number;
        tx_type: 'deposit' | 'savings' | 'profit' | 'withdrawal';
        amount: number;
        note: string;
      }>('SELECT * FROM investor_transactions WHERE id = ?', [txId]);
      if (!tx) {
        res.status(404).json({ error: 'লেনদেনের এন্ট্রি পাওয়া যায়নি।' });
        return;
      }
      const inv = await dbGet<{
        id: number;
        investor_code: string;
        full_name: string;
        initial_capital: number;
        monthly_savings: number;
        invested_amount: number;
        total_profit_earned: number;
        profit_withdrawn: number;
      }>('SELECT * FROM investors WHERE id = ?', [tx.investor_id]);
      if (inv) {
        const oldAmt = Number(tx.amount || 0);
        const isOldSavings = tx.tx_type === 'savings' || (tx.tx_type === 'deposit' && (tx.note || '').includes('সঞ্চয়'));
        let initCap = Number(inv.initial_capital || 0);
        let sav = Number(inv.monthly_savings || 0);
        let totalInv = Number(inv.invested_amount || 0);
        let profitEarned = Number(inv.total_profit_earned || 0);
        let profitWithdrawn = Number(inv.profit_withdrawn || 0);

        if (tx.tx_type === 'deposit') {
          totalInv -= oldAmt;
          if (isOldSavings) sav -= oldAmt;
          else initCap -= oldAmt;
        } else if (tx.tx_type === 'savings') {
          totalInv -= oldAmt;
          sav -= oldAmt;
        } else if (tx.tx_type === 'profit') {
          profitEarned -= oldAmt;
        } else if (tx.tx_type === 'withdrawal') {
          profitWithdrawn -= oldAmt;
        }

        await dbRun(
          `UPDATE investors
           SET initial_capital = ?, monthly_savings = ?, invested_amount = ?, total_profit_earned = ?, profit_withdrawn = ?
           WHERE id = ?`,
          [
            Math.max(0, initCap),
            Math.max(0, sav),
            Math.max(0, totalInv),
            Math.max(0, profitEarned),
            Math.max(0, profitWithdrawn),
            inv.id,
          ]
        );

        await logAudit({
          actorEmail: req.auth!.email || req.auth!.username,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'DELETE_INVESTOR_TX',
          entityType: 'investor',
          entityId: inv.investor_code,
          details: `${inv.full_name} এর ভুল লেনদেন (${tx.tx_type}: ৳${oldAmt}) বাতিল করা হয়েছে।`,
          beforeObj: tx,
        });
      }
      await dbRun('DELETE FROM investor_transactions WHERE id = ?', [txId]);
      res.json({ ok: true });
    })
  );

  // Admin: Bulk Import Parsed Bijoy/PDF/CSV Ledger Rows
  app.post(
    '/api/admin/import-ledger',
    requireAuth(['superadmin', 'admin', 'staff']),
    wrap(async (req: AuthedRequest, res) => {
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
        const memberNo = row.memberNo?.trim() ? row.memberNo.trim().toUpperCase() : await generateMemberNo();
        let memberRow = await dbGet<{ id: number }>('SELECT id FROM members WHERE UPPER(member_no) = UPPER(?)', [
          memberNo,
        ]);

        if (!memberRow) {
          const id = await dbInsert(
            `INSERT INTO members (member_no, name, phone, address, status, joined_at, created_by)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              memberNo,
              row.name.trim(),
              row.phone?.trim() || '01700000000',
              row.address?.trim() || '',
              'active',
              today,
              `import:${req.auth!.email || req.auth!.username}`,
            ]
          );
          memberRow = { id };
          importedMembers++;
        }

        const principal = Number(row.principalAmount || 0);
        if (principal > 0) {
          const totalPayable = Number(row.totalPayable || Math.round(principal * 1.2));
          const paidAmount = Number(row.paidAmount || 0);
          const totalInst = Math.max(1, Number(row.totalInstallments || 12));
          const freq = row.frequency || 'monthly';
          const freqDays = freq === 'daily' ? 1 : freq === 'monthly' ? 30 : 7;
          const paidInst = Math.min(totalInst, Number(row.paidInstallments || 0));
          const instAmount = Math.ceil(totalPayable / totalInst);
          const status = paidAmount >= totalPayable ? 'closed' : 'active';
          const loanCode = await generateLoanCode();

          await dbRun(
            `INSERT INTO loans (
               member_id, loan_code, principal_amount, interest_rate, total_payable, installment_amount,
               total_installments, paid_installments, paid_amount, frequency, start_date, next_due_date, status, purpose
             ) VALUES (?, ?, ?, 20, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'পিডিএফ/বিজয় হিসাব থেকে ইম্পোর্ট')`,
            [
              memberRow.id,
              loanCode,
              principal,
              totalPayable,
              instAmount,
              totalInst,
              paidInst,
              paidAmount,
              freq,
              today,
              addDays(today, freqDays),
              status,
            ]
          );
          importedLoans++;
        }
      }

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'BULK_IMPORT_LEDGER',
        entityType: 'ledger',
        entityId: 'PDF-BIJOY-IMPORT',
        details: `${importedMembers} জন সদস্য ও ${importedLoans}টি ঋণ হিসাব বিজয়/পিডিএফ লেজার থেকে ইম্পোর্ট করা হয়েছে।`,
      });

      res.status(201).json({ importedMembers, importedLoans });
    })
  );

  // Audit Logs (Superadmin entries strictly hidden from Admin/Staff/Viewer)
  app.get(
    '/api/admin/audit-logs',
    requireAuth(['superadmin', 'admin', 'staff', 'viewer']),
    wrap(async (req: AuthedRequest, res) => {
      const limit = Math.min(200, Number(req.query.limit || 80));
      const isSuper = req.auth!.role === 'superadmin';
      const logs = isSuper
        ? await dbAll('SELECT * FROM audit_logs ORDER BY id DESC LIMIT ?', [limit])
        : await dbAll(
            `SELECT * FROM audit_logs
             WHERE LOWER(COALESCE(actor_role, '')) != 'superadmin'
               AND LOWER(COALESCE(actor_email, '')) != LOWER(?)
             ORDER BY id DESC LIMIT ?`,
            [SUPERADMIN_EMAIL, limit]
          );
      res.json(logs);
    })
  );

  // Manage Team Users & Role Permissions (Admins can create/edit/delete non-superadmin users; superadmin is invisible to admins)
  app.get(
    '/api/admin/users',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const isSuper = req.auth!.role === 'superadmin';
      const users = isSuper
        ? await dbAll(
            'SELECT id, email, username, phone, full_name, role, photo_url, permissions_json, is_active, created_at FROM users ORDER BY id ASC'
          )
        : await dbAll(
            `SELECT id, email, username, phone, full_name, role, photo_url, permissions_json, is_active, created_at
             FROM users
             WHERE LOWER(COALESCE(role, '')) != 'superadmin'
               AND LOWER(COALESCE(email, '')) != LOWER(?)
             ORDER BY id ASC`,
            [SUPERADMIN_EMAIL]
          );
      res.json(users);
    })
  );

  app.post(
    '/api/admin/users',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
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

      const requestedRole = role || 'staff';
      if (req.auth!.role !== 'superadmin' && requestedRole === 'superadmin') {
        res.status(403).json({ error: 'এই রোল নির্ধারণের অনুমতি নেই।' });
        return;
      }

      const hashed = hashPassword(password);
      try {
        const userId = await dbInsert(
          `INSERT INTO users (email, username, phone, password_hash, full_name, role, permissions_json, is_active)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            email?.trim() || null,
            username?.trim()?.toLowerCase() || null,
            phone?.trim() || null,
            hashed,
            fullName.trim(),
            requestedRole,
            JSON.stringify(permissions || {}),
          ]
        );

        await logAudit({
          actorEmail: req.auth!.email || req.auth!.username,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'CREATE_USER',
          entityType: 'user',
          entityId: String(userId),
          details: `নতুন ${requestedRole} অ্যাকাউন্ট (${fullName.trim()} / ${email || username}) তৈরি করা হয়েছে।`,
        });

        res.status(201).json({ id: userId });
      } catch {
        res.status(409).json({ error: 'এই ইমেইল বা ইউজারনেম ইতিমধ্যেই বিদ্যমান।' });
      }
    })
  );

  app.patch(
    '/api/admin/users/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const targetId = Number(req.params.id);
      const { role, isActive, permissions } = req.body as {
        role?: string;
        isActive?: number;
        permissions?: Record<string, boolean>;
      };

      const target = await dbGet<{
        id: number;
        email: string | null;
        full_name: string;
        role: string;
        is_active: number;
        permissions_json: string;
      }>('SELECT id, email, full_name, role, is_active, permissions_json FROM users WHERE id = ?', [targetId]);

      if (!target) {
        res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
        return;
      }
      if (
        (target.role === 'superadmin' || target.email?.toLowerCase() === SUPERADMIN_EMAIL) &&
        req.auth!.role !== 'superadmin'
      ) {
        res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
        return;
      }
      if (role === 'superadmin' && req.auth!.role !== 'superadmin') {
        res.status(403).json({ error: 'এই রোল নির্ধারণের অনুমতি নেই।' });
        return;
      }
      if (target.email?.toLowerCase() === SUPERADMIN_EMAIL && ((role && role !== 'superadmin') || isActive === 0)) {
        res.status(400).json({ error: 'মূল অ্যাকাউন্টের রোল বা সক্রিয় অবস্থা পরিবর্তন করা যাবে না।' });
        return;
      }

      await dbRun('UPDATE users SET role = ?, is_active = ?, permissions_json = ? WHERE id = ?', [
        role || target.role,
        isActive !== undefined ? isActive : target.is_active,
        permissions ? JSON.stringify(permissions) : target.permissions_json || '{}',
        targetId,
      ]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'UPDATE_USER_ACCESS',
        entityType: 'user',
        entityId: String(targetId),
        details: `${target.full_name} এর এক্সেস রোল (${target.role} → ${role || target.role}) ও স্ট্যাটাস হালনাগাদ করা হয়েছে।`,
      });

      res.json({ ok: true });
    })
  );

  app.delete(
    '/api/admin/users/:id',
    requireAuth(['superadmin', 'admin']),
    wrap(async (req: AuthedRequest, res) => {
      const targetId = Number(req.params.id);
      if (targetId === req.auth!.userId) {
        res.status(400).json({ error: 'নিজের চলমান অ্যাকাউন্ট মুছে ফেলা যাবে না।' });
        return;
      }

      const target = await dbGet<{
        id: number;
        email: string | null;
        full_name: string;
        role: string;
      }>('SELECT id, email, full_name, role FROM users WHERE id = ?', [targetId]);

      if (!target) {
        res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
        return;
      }
      if (target.role === 'superadmin' || target.email?.toLowerCase() === SUPERADMIN_EMAIL) {
        if (req.auth!.role !== 'superadmin') {
          res.status(404).json({ error: 'ইউজার পাওয়া যায়নি।' });
        } else {
          res.status(400).json({ error: 'সিস্টেমের মূল অ্যাকাউন্ট মুছে ফেলা যাবে না।' });
        }
        return;
      }

      await dbRun('UPDATE investors SET user_id = NULL WHERE user_id = ?', [targetId]);
      await dbRun('DELETE FROM users WHERE id = ?', [targetId]);

      await logAudit({
        actorEmail: req.auth!.email || req.auth!.username,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'DELETE_USER',
        entityType: 'user',
        entityId: String(targetId),
        details: `${target.full_name} (${target.email || target.role}) এর এক্সেস বাদ দেওয়া হয়েছে।`,
      });

      res.json({ ok: true });
    })
  );

  // IT & Read-Only SQL Console (Restricted to superadmin role)
  app.post(
    '/api/superadmin/sql',
    requireAuth(['superadmin']),
    wrap(async (req: AuthedRequest, res) => {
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
      const allowedStart = IS_POSTGRES
        ? upper.startsWith('SELECT') || upper.startsWith('WITH') || upper.startsWith('EXPLAIN')
        : upper.startsWith('SELECT') || upper.startsWith('WITH') || upper.startsWith('PRAGMA') || upper.startsWith('EXPLAIN');
      const forbiddenKeywords = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|VACUUM|REINDEX|TRUNCATE|GRANT|REVOKE)\b/i;

      if (!allowedStart || forbiddenKeywords.test(cleaned)) {
        res.status(403).json({ error: 'এসকিউএল কনসোলে শুধুমাত্র রিড-অনলি (SELECT / WITH / EXPLAIN) কোয়েরি অনুমোদিত।' });
        return;
      }

      try {
        const rows = await runReadOnlySql(cleaned);
        await logAudit({
          actorEmail: req.auth!.email || req.auth!.username,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'SQL_CONSOLE_QUERY',
          entityType: 'database',
          entityId: IS_POSTGRES ? 'POSTGRES' : 'SQLITE',
          details: `প্রধান এডমিন এসকিউএল কনসোলে কোয়েরি চালিয়েছেন (${rows.length}টি সারি)।`,
        });

        res.json({ rows: rows.slice(0, 200), totalRows: rows.length });
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'SQL execution error' });
      }
    })
  );

  // Full Database Schema + Supabase Migration DDL + JSON Backup
  app.get(
    '/api/superadmin/it-info',
    requireAuth(['superadmin']),
    wrap(async (_req, res) => {
      const tables = await getDbTablesInfo();

      const supabaseDdl = `-- সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প — PostgreSQL / Supabase Migration DDL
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
);`;

      res.json({
        tables,
        supabaseUrl: process.env.VITE_SUPABASE_URL || 'https://emlqdupekpnckvslphws.supabase.co',
        supabaseDdl,
        nodeVersion: process.version,
        dbPath: DB_PATH,
        dbEngine: IS_POSTGRES ? 'postgres' : 'sqlite',
        isVercel: IS_VERCEL,
      });
    })
  );

  app.get(
    '/api/superadmin/backup',
    requireAuth(['superadmin']),
    wrap(async (_req, res) => {
      const [
        members,
        loans,
        installments,
        investors,
        investorTransactions,
        otherLedger,
        founderMonthlySavings,
        paymentRequests,
        auditLogs,
        siteSettings,
      ] = await Promise.all([
        dbAll('SELECT * FROM members'),
        dbAll('SELECT * FROM loans'),
        dbAll('SELECT * FROM installments'),
        dbAll('SELECT * FROM investors'),
        dbAll('SELECT * FROM investor_transactions'),
        dbAll('SELECT * FROM other_ledger'),
        dbAll('SELECT * FROM founder_monthly_savings ORDER BY sort_order ASC, id ASC'),
        dbAll('SELECT * FROM payment_requests'),
        dbAll('SELECT * FROM audit_logs'),
        dbAll('SELECT * FROM site_settings'),
      ]);

      res.json({
        exportedAt: new Date().toISOString(),
        project: 'সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প',
        members,
        loans,
        installments,
        investors,
        investorTransactions,
        otherLedger,
        founderMonthlySavings,
        paymentRequests,
        auditLogs,
        siteSettings,
      });
    })
  );

  // Express JSON error handler (ensures API never falls back to HTML error page)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('API Error:', err);
    if (!res.headersSent) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'সার্ভারে অভ্যন্তরীণ ত্রুটি ঘটেছে।',
      });
    }
  });

  return app;
}
