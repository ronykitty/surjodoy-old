import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  Copy,
  CreditCard,
  Database,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileText,
  Globe,
  Image as ImageIcon,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageCircle,
  Phone,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Terminal,
  Trash2,
  Upload,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { convertBijoyToUnicode, formatBDT, formatBanglaDate, toBanglaDigits } from '../lib/bijoy';
import { CLIENT_DEFAULT_SITE_CONTENT } from '../lib/defaultSiteContent';
import { compressImageToDataUrl } from '../lib/imageUpload';
import { ParsedLedgerRow, extractTextFromPdfFile, parseLedgerTextToRows } from '../lib/pdfImport';
import { SUPABASE_URL, checkSupabaseConnectivity } from '../lib/supabase';
import {
  AuditLogRecord,
  AuthUser,
  FounderSavingRow,
  InstallmentRecord,
  InvestorRecord,
  LoanRecord,
  MemberRecord,
  OtherLedgerEntry,
  PaymentRequestRecord,
  SiteContent,
  TeamUserRecord,
} from '../types';
import { AvatarImg } from './AvatarImg';
import {
  CashflowChart,
  FounderCapitalBarChart,
  FounderMonthlySavingsChart,
  FundUtilizationChart,
  PaymentMethodAndLedgerChart,
  PortfolioDonutChart,
} from './Charts';
import { PaidDueSeal, SurjodoyAutoSeal } from './OfficialSeal';
import { PrintModal, PrintableReceiptData } from './PrintModal';

type AdminTab =
  | 'overview'
  | 'members'
  | 'payments'
  | 'investors'
  | 'ledger'
  | 'import'
  | 'reports'
  | 'audit'
  | 'cms'
  | 'roles'
  | 'sql';

interface AdminConsoleProps {
  authUser: AuthUser | null;
  authToken: string | null;
  onAuthSuccess: (token: string, user: AuthUser) => void;
  onUserUpdated?: (patch: Partial<AuthUser>) => void;
  onLogout: () => void;
  onBackHome: () => void;
  onOpenInvestorPortal: () => void;
}

export function AdminConsole({
  authUser,
  authToken,
  onAuthSuccess,
  onUserUpdated,
  onLogout,
  onBackHome,
  onOpenInvestorPortal,
}: AdminConsoleProps) {
  // Direct Login State (No sign-up or setup UI)
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Workspace State
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [dashPeriod, setDashPeriod] = useState<'all' | 'month' | '7d' | 'today'>('all');
  const [showCashAudit, setShowCashAudit] = useState(false);
  const [globalActionMsg, setGlobalActionMsg] = useState('');
  const [reportFilter, setReportFilter] = useState<
    'all' | 'active' | 'due' | 'closed' | 'founders' | 'ledger' | 'collectors'
  >('all');
  const [reportSearch, setReportSearch] = useState('');
  const [reportShowSeals, setReportShowSeals] = useState(true);
  const [reportAutoSeal, setReportAutoSeal] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loadingData, setLoadingData] = useState(false);

  const [overview, setOverview] = useState<{
    summary: Record<string, number>;
    reconciliationIssues?: Array<{
      loanId: number;
      loanCode: string;
      memberId: number;
      memberNo: string;
      memberName: string;
      loanPaidAmount: number;
      installmentsSum: number;
      diff: number;
    }>;
    collectorStats?: Array<{ collector: string; installmentCount: number; totalCollected: number }>;
    paymentMethodStats?: Array<{ method: string; count: number; total: number }>;
    otherLedgerMonthlySeries?: Array<{ month: string; income: number; expense: number }>;
    recentInstallments: InstallmentRecord[];
    pendingRequests: PaymentRequestRecord[];
    monthlySeries: Array<{ month: string; collected: number; disbursed: number }>;
  } | null>(null);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [investors, setInvestors] = useState<InvestorRecord[]>([]);
  const [otherLedger, setOtherLedger] = useState<{
    income: OtherLedgerEntry[];
    expense: OtherLedgerEntry[];
    founderMonthlySavings: FounderSavingRow[];
    loanChargeRules: Array<{ range: string; fee: number }>;
  } | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [teamUsers, setTeamUsers] = useState<TeamUserRecord[]>([]);

  // Search, Filters & Pagination
  const [memberSearch, setMemberSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState<'all' | 'active' | 'repeat' | 'overdue' | 'completed'>('all');
  const [memberPage, setMemberPage] = useState(1);
  const [detailMember, setDetailMember] = useState<MemberRecord | null>(null);
  const [profileLoanFilter, setProfileLoanFilter] = useState<'all' | number>('all');
  const [editingMemberProfile, setEditingMemberProfile] = useState(false);
  const [editMemberForm, setEditMemberForm] = useState({
    name: '',
    fatherOrHusband: '',
    phone: '',
    email: '',
    nid: '',
    address: '',
    occupation: '',
    photoUrl: '',
  });
  const [memberCredReveal, setMemberCredReveal] = useState<{
    memberNo: string;
    phone: string;
    password: string;
  } | null>(null);
  const [profileActionMsg, setProfileActionMsg] = useState('');
  const [copiedMemberNo, setCopiedMemberNo] = useState('');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [ledgerView, setLedgerView] = useState<'income' | 'expense'>('income');
  const [newOtherEntry, setNewOtherEntry] = useState({
    entryType: 'income' as 'income' | 'expense',
    entryMonth: 'নভেম্বর ২০২৬',
    description: '',
    amount: '',
  });
  const [founderSavingModal, setFounderSavingModal] = useState<{
    id?: number;
    month: string;
    faysal: string;
    noman: string;
    tajul: string;
    ikbal: string;
    mikail: string;
  } | null>(null);
  const [savingFounderRow, setSavingFounderRow] = useState(false);
  const [ledgerActionMsg, setLedgerActionMsg] = useState('');
  const [editingLedgerRow, setEditingLedgerRow] = useState<{
    id: number;
    entryMonth: string;
    description: string;
    amount: string;
  } | null>(null);
  const [confirmDeleteLedgerId, setConfirmDeleteLedgerId] = useState<number | null>(null);

  // Loan & Installment Mistake Correction State
  const [editingLoan, setEditingLoan] = useState<{
    id: number;
    principalAmount: string;
    interestRate: string;
    totalInstallments: string;
    frequency: 'weekly' | 'monthly' | 'daily';
    purpose: string;
    notes: string;
    nextDueDate: string;
    status: 'active' | 'closed' | 'overdue';
  } | null>(null);
  const [confirmDeleteLoanId, setConfirmDeleteLoanId] = useState<number | null>(null);
  const [editingInstallment, setEditingInstallment] = useState<{
    id: number;
    amount: string;
    paymentMethod: 'cash' | 'bkash' | 'nagad' | 'rocket' | 'bank' | 'bangla_qr';
    paidAt: string;
    notes: string;
  } | null>(null);
  const [confirmDeleteInstallmentId, setConfirmDeleteInstallmentId] = useState<number | null>(null);

  // Modals
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [newMember, setNewMember] = useState({
    memberNo: '',
    name: '',
    fatherOrHusband: '',
    phone: '',
    nid: '',
    address: '',
    occupation: '',
    photoUrl: '',
    principalAmount: '30000',
    interestRate: '20',
    totalInstallments: '12',
    frequency: 'monthly',
    purpose: 'ক্ষুদ্র ব্যবসা মূলধন',
    guarantorName: '',
    guarantorPhone: '',
  });

  const [collectTarget, setCollectTarget] = useState<{ member: MemberRecord; loan: LoanRecord } | null>(null);
  const [collectAmount, setCollectAmount] = useState('');
  const [collectMethod, setCollectMethod] = useState<'cash' | 'bkash' | 'nagad' | 'rocket' | 'bank' | 'bangla_qr'>('cash');
  const [collectTrxId, setCollectTrxId] = useState('');
  const [collectNotes, setCollectNotes] = useState('');

  const [issueLoanMember, setIssueLoanMember] = useState<MemberRecord | null>(null);
  const [newLoanForm, setNewLoanForm] = useState({
    principalAmount: '30000',
    interestRate: '20',
    totalInstallments: '12',
    frequency: 'monthly',
    purpose: 'পুনরায় ব্যবসায়িক মূলধন',
    guarantorName: '',
    guarantorPhone: '',
  });

  // Investor Modals & Profile Detail
  const [addInvestorOpen, setAddInvestorOpen] = useState(false);
  const [newInv, setNewInv] = useState({
    fullName: '',
    username: '',
    password: '',
    phone: '',
    email: '',
    photoUrl: '',
    investedAmount: '',
    sharePercent: '',
  });
  const [detailInvestor, setDetailInvestor] = useState<InvestorRecord | null>(null);
  const [editingInvTx, setEditingInvTx] = useState<{
    id: number;
    txType: 'deposit' | 'savings' | 'profit' | 'withdrawal';
    amount: string;
    note: string;
    txDate: string;
  } | null>(null);
  const [confirmDeleteInvTxId, setConfirmDeleteInvTxId] = useState<number | null>(null);
  const [invActionMsg, setInvActionMsg] = useState('');
  const [editInvestorTarget, setEditInvestorTarget] = useState<InvestorRecord | null>(null);
  const [editInvForm, setEditInvForm] = useState({
    fullName: '',
    fatherName: '',
    nid: '',
    phone: '',
    email: '',
    photoUrl: '',
  });
  const [credentialReveal, setCredentialReveal] = useState<{
    title: string;
    username: string;
    password: string;
  } | null>(null);
  const [invTxTarget, setInvTxTarget] = useState<InvestorRecord | null>(null);
  const [invTxForm, setInvTxForm] = useState({
    txType: 'savings' as 'deposit' | 'savings' | 'profit' | 'withdrawal',
    amount: '',
    note: '',
  });
  const [inlineInvTx, setInlineInvTx] = useState({
    txType: 'savings' as 'deposit' | 'savings' | 'profit' | 'withdrawal',
    amount: '2000',
    note: 'মাসিক সঞ্চয় জমা',
  });
  const [modalError, setModalError] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);

  // Bijoy / PDF Import State
  const [importRawText, setImportRawText] = useState('');
  const [forceBijoy, setForceBijoy] = useState(true);
  const [parsedRows, setParsedRows] = useState<ParsedLedgerRow[]>([]);
  const [importStatusMsg, setImportStatusMsg] = useState('');
  const [importingPdf, setImportingPdf] = useState(false);

  // Roles & Team State (Superadmin)
  const [newTeamUser, setNewTeamUser] = useState({
    fullName: '',
    email: '',
    username: '',
    phone: '',
    password: '',
    role: 'staff' as 'admin' | 'staff' | 'viewer' | 'superadmin',
  });

  // Superadmin SQL & IT Console State
  const [sqlQuery, setSqlQuery] = useState(
    'SELECT member_no, name, phone, status, joined_at FROM members ORDER BY id DESC LIMIT 20'
  );
  const [sqlRows, setSqlRows] = useState<Array<Record<string, unknown>>>([]);
  const [sqlError, setSqlError] = useState('');
  const [itInfo, setItInfo] = useState<{
    tables: Array<{ name: string; sql: string; count: number }>;
    supabaseUrl: string;
    supabaseDdl: string;
    nodeVersion: string;
    dbPath: string;
    dbEngine?: 'postgres' | 'sqlite';
    isVercel?: boolean;
  } | null>(null);
  const [supabaseCheck, setSupabaseCheck] = useState<{ connected: boolean; detail: string } | null>(null);

  // Print Modal
  const [printData, setPrintData] = useState<PrintableReceiptData | null>(null);

  // Site CMS State (Admin & Superadmin)
  const [cmsContent, setCmsContent] = useState<SiteContent>(CLIENT_DEFAULT_SITE_CONTENT);
  const [cmsSaving, setCmsSaving] = useState(false);
  const [cmsSaveMsg, setCmsSaveMsg] = useState('');
  const [dataLoadError, setDataLoadError] = useState('');

  // Team Access & Password Management State
  const [teamActionMsg, setTeamActionMsg] = useState('');
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<number | null>(null);
  const [pwForm, setPwForm] = useState({ currentPassword: '', newPassword: '' });
  const [pwMsg, setPwMsg] = useState('');

  const isStaffAccess =
    authUser && ['superadmin', 'admin', 'staff', 'viewer'].includes(authUser.role);
  const isSuperadmin = authUser?.role === 'superadmin';
  const isAdminAccess = authUser?.role === 'superadmin' || authUser?.role === 'admin';
  const canMutate = authUser && ['superadmin', 'admin', 'staff'].includes(authUser.role);

  const authHeaders = useMemo(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken || ''}`,
    }),
    [authToken]
  );

  const getMemberUserType = (m: MemberRecord) => {
    const loans = m.loans || [];
    const activeCount = loans.filter((l) => l.status === 'active').length;
    const overdueCount = loans.filter((l) => l.status === 'overdue').length;
    const closedCount = loans.filter((l) => l.status === 'closed').length;
    const isRepeat = loans.length >= 2;

    if (overdueCount > 0) {
      return {
        label: isRepeat ? `বকেয়া · পুনরায় (${toBanglaDigits(loans.length)}টি)` : 'বকেয়া সতর্কতা',
        toneClass: 'bg-red-50 text-red-700 border-red-200',
        isRepeat,
      };
    }
    if (isRepeat && activeCount > 0) {
      return {
        label: `পুনরায় ঋণগ্রহীতা (${toBanglaDigits(loans.length)}টি)`,
        toneClass: 'bg-sky-50 text-sky-800 border-sky-200',
        isRepeat: true,
      };
    }
    if (isRepeat && closedCount === loans.length) {
      return {
        label: `বিশ্বস্ত রিপিট গ্রাহক (${toBanglaDigits(loans.length)}টি)`,
        toneClass: 'bg-emerald-50 text-[#0B5D38] border-emerald-200',
        isRepeat: true,
      };
    }
    if (loans.length > 0 && closedCount === loans.length) {
      return {
        label: 'পরিশোধিত গ্রাহক',
        toneClass: 'bg-emerald-50 text-[#0B5D38] border-emerald-200',
        isRepeat: false,
      };
    }
    if (loans.length > 0 && loans[0].paid_installments <= 1) {
      return {
        label: 'নতুন গ্রাহক',
        toneClass: 'bg-amber-50 text-amber-800 border-amber-200',
        isRepeat: false,
      };
    }
    return {
      label: 'নিয়মিত গ্রাহক',
      toneClass: 'bg-slate-100 text-slate-700 border-slate-200',
      isRepeat: false,
    };
  };

  const openMemberProfile = (m: MemberRecord) => {
    setDetailMember(m);
    setProfileLoanFilter('all');
    setEditingMemberProfile(false);
    setMemberCredReveal(null);
    setProfileActionMsg('');
    setEditMemberForm({
      name: m.name || '',
      fatherOrHusband: m.father_or_husband || '',
      phone: m.phone || '',
      email: m.email || '',
      nid: m.nid || '',
      address: m.address || '',
      occupation: m.occupation || '',
      photoUrl: m.photo_url || '',
    });
  };

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    return members.filter((m) => {
      const matchesSearch =
        !q ||
        m.name.toLowerCase().includes(q) ||
        m.member_no.toLowerCase().includes(q) ||
        m.phone.includes(memberSearch.trim()) ||
        (m.address || '').toLowerCase().includes(q) ||
        (m.loans || []).some((l) => l.loan_code.toLowerCase().includes(q));
      const matchesFilter =
        memberFilter === 'all'
          ? true
          : memberFilter === 'repeat'
          ? (m.loans || []).length >= 2
          : m.status === memberFilter;
      return matchesSearch && matchesFilter;
    });
  }, [members, memberSearch, memberFilter]);

  const pageSize = 25;
  const totalMemberPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize));
  const safeMemberPage = Math.min(memberPage, totalMemberPages);
  const pagedMembers = useMemo(
    () => filteredMembers.slice((safeMemberPage - 1) * pageSize, safeMemberPage * pageSize),
    [filteredMembers, safeMemberPage]
  );

  const refreshAll = async () => {
    if (!authToken || !isStaffAccess) return;
    setLoadingData(true);
    setDataLoadError('');
    try {
      const fetchOpts: RequestInit = { headers: authHeaders, cache: 'no-store' };
      const [ovRes, memRes, invRes, audRes, ledRes, cmsRes] = await Promise.all([
        fetch('/api/admin/overview', fetchOpts),
        fetch('/api/admin/members', fetchOpts),
        fetch('/api/admin/investors', fetchOpts),
        fetch('/api/admin/audit-logs', fetchOpts),
        fetch('/api/admin/other-ledger', fetchOpts),
        fetch('/api/public/site-content', { cache: 'no-store' }),
      ]);
      if (ovRes.ok) {
        setOverview(await ovRes.json());
      } else {
        const errBody = await ovRes.json().catch(() => ({}));
        setDataLoadError(
          errBody.error || `ড্যাশবোর্ড ডেটা লোড হয়নি (HTTP ${ovRes.status})। অনুগ্রহ করে পুনরায় লগইন করুন।`
        );
      }
      if (memRes.ok) {
        const memData: MemberRecord[] = await memRes.json();
        setMembers(memData);
        setDetailMember((prev) => (prev ? memData.find((x) => Number(x.id) === Number(prev.id)) || prev : null));
      }
      if (invRes.ok) {
        const invData: InvestorRecord[] = await invRes.json();
        setInvestors(invData);
        setDetailInvestor((prev) => (prev ? invData.find((x) => Number(x.id) === Number(prev.id)) || prev : null));
      }
      if (audRes.ok) setAuditLogs(await audRes.json());
      if (ledRes.ok) setOtherLedger(await ledRes.json());
      if (cmsRes.ok) setCmsContent(await cmsRes.json());

      if (isAdminAccess) {
        const uRes = await fetch('/api/admin/users', fetchOpts);
        if (uRes.ok) setTeamUsers(await uRes.json());
      }
      if (isSuperadmin) {
        const itRes = await fetch('/api/superadmin/it-info', fetchOpts);
        if (itRes.ok) setItInfo(await itRes.json());
      }
    } catch {
      setDataLoadError('সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।');
    } finally {
      setLoadingData(false);
    }
  };

  useEffect(() => {
    if (isStaffAccess) {
      refreshAll();
    }
  }, [authToken, authUser?.role]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: loginId, password: loginPassword }),
      });
      const rawText = await res.text();
      let data: { error?: string; token?: string; user?: AuthUser } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        // Non-JSON response
      }
      if (!res.ok || !data.token || !data.user) {
        setAuthError(
          data.error || `সার্ভার ত্রুটি (HTTP ${res.status}): অনুগ্রহ করে ইমেইল ও পাসওয়ার্ড পরীক্ষা করুন।`
        );
      } else {
        onAuthSuccess(data.token, data.user);
        if (data.user.role === 'investor') {
          onOpenInvestorPortal();
        }
      }
    } catch {
      setAuthError('সার্ভার সংযোগে ত্রুটি। অনুগ্রহ করে ইন্টারনেট বা সার্ভার স্ট্যাটাস পরীক্ষা করুন।');
    } finally {
      setAuthLoading(false);
    }
  };

  // Unauthenticated / Non-Staff Direct Login Gate on /admin (Zero sign-up or setup option)
  if (!authUser || !isStaffAccess) {
    return (
      <div className="min-h-screen bg-slate-100/90 flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-[420px] bg-white border border-slate-200 rounded-2xl p-8 shadow-sm space-y-6">
          <div className="text-center space-y-2.5">
            <img
              src="/assets/aistudio/logo-horizontal-color_0a22b5ab.svg"
              alt="সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প"
              className="h-12 mx-auto object-contain"
            />
            <p className="text-xs text-slate-500 font-medium">
              নতুন দিনের স্বপ্ন, আপনার পাশে আমরা · অভ্যন্তরীণ ERP পোর্টাল
            </p>
          </div>

          <form onSubmit={handleAdminLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">ইমেইল বা ইউজারনেম</label>
              <input
                type="text"
                required
                autoComplete="username"
                value={loginId}
                onChange={(e) => setLoginId(e.target.value)}
                placeholder="আপনার ইমেইল বা ইউজারনেম লিখুন"
                className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B5D38]/20 focus:border-[#0B5D38]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">পাসওয়ার্ড</label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="আপনার পাসওয়ার্ড লিখুন"
                  className="w-full px-3.5 py-2.5 pr-10 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B5D38]/20 focus:border-[#0B5D38]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                  aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {authError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors disabled:opacity-60"
            >
              {authLoading ? 'যাচাই হচ্ছে...' : 'ERP ড্যাশবোর্ডে লগইন'}
            </button>
          </form>

          <div className="pt-4 border-t border-slate-200 text-center">
            <button
              type="button"
              onClick={onBackHome}
              className="text-xs font-medium text-[#0B5D38] hover:underline inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              মূল ওয়েবসাইটে ফিরে যান
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Action Handlers inside Admin Console
  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setSubmittingAction(true);
    try {
      const res = await fetch('/api/admin/members', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          memberNo: newMember.memberNo,
          name: newMember.name,
          fatherOrHusband: newMember.fatherOrHusband,
          phone: newMember.phone,
          nid: newMember.nid,
          address: newMember.address,
          occupation: newMember.occupation,
          photoUrl: newMember.photoUrl,
          initialLoan:
            Number(newMember.principalAmount) > 0
              ? {
                  principalAmount: Number(newMember.principalAmount),
                  interestRate: Number(newMember.interestRate),
                  totalInstallments: Number(newMember.totalInstallments),
                  frequency: newMember.frequency,
                  purpose: newMember.purpose,
                  guarantorName: newMember.guarantorName,
                  guarantorPhone: newMember.guarantorPhone,
                }
              : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const createdName = newMember.name;
        const principalNum = Number(newMember.principalAmount || 0);
        setAddMemberOpen(false);
        setNewMember({
          memberNo: '',
          name: '',
          fatherOrHusband: '',
          phone: '',
          nid: '',
          address: '',
          occupation: '',
          photoUrl: '',
          principalAmount: '30000',
          interestRate: '20',
          totalInstallments: '12',
          frequency: 'monthly',
          purpose: 'ক্ষুদ্র ব্যবসা মূলধন',
          guarantorName: '',
          guarantorPhone: '',
        });
        await refreshAll();
        setGlobalActionMsg(
          `নতুন গ্রাহক ${createdName} (${data.memberNo || ''}) সংরক্ষিত হয়েছে${
            principalNum > 0
              ? ` ও ${formatBDT(principalNum)} ঋণ বিতরণ অনুযায়ী হাতে নগদ ব্যালেন্স সমন্বিত হয়েছে।`
              : '।'
          }`
        );
      } else {
        setModalError(data.error || 'গ্রাহক সংরক্ষণ করা যায়নি।');
      }
    } catch {
      setModalError('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন।');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCollectInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!collectTarget) return;
    setModalError('');
    setSubmittingAction(true);
    try {
      const res = await fetch('/api/admin/installments', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          loanId: collectTarget.loan.id,
          amount: Number(collectAmount),
          paymentMethod: collectMethod,
          trxId: collectTrxId,
          notes: collectNotes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const target = collectTarget;
        const amtNum = Number(collectAmount);
        setCollectTarget(null);
        await refreshAll();
        setGlobalActionMsg(
          `${target.member.name} (${target.loan.loan_code}) এর ${formatBDT(amtNum)} কিস্তি আদায় ও নগদ ব্যালেন্স সমন্বিত হয়েছে।`
        );
        setPrintData({
          member: target.member,
          loan: {
            ...target.loan,
            paid_amount: data.paidAmount,
            paid_installments: data.installmentNo,
          },
          installment: {
            receipt_no: data.receiptNo,
            installment_no: data.installmentNo,
            amount: amtNum,
            paid_at: new Date().toISOString(),
            payment_method: collectMethod,
            trx_id: collectTrxId,
            collected_by: authUser.fullName,
          },
        });
      } else {
        setModalError(data.error || 'কিস্তি জমা করা যায়নি।');
      }
    } catch {
      setModalError('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন।');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleIssueLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueLoanMember) return;
    setModalError('');
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/admin/members/${issueLoanMember.id}/loans`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          principalAmount: Number(newLoanForm.principalAmount),
          interestRate: Number(newLoanForm.interestRate),
          totalInstallments: Number(newLoanForm.totalInstallments),
          frequency: newLoanForm.frequency,
          purpose: newLoanForm.purpose,
          guarantorName: newLoanForm.guarantorName,
          guarantorPhone: newLoanForm.guarantorPhone,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const mName = issueLoanMember.name;
        const pAmt = Number(newLoanForm.principalAmount || 0);
        setIssueLoanMember(null);
        setNewLoanForm({
          principalAmount: '30000',
          interestRate: '20',
          totalInstallments: '12',
          frequency: 'monthly',
          purpose: 'পুনরায় ব্যবসায়িক মূলধন',
          guarantorName: '',
          guarantorPhone: '',
        });
        await refreshAll();
        setProfileActionMsg(`নতুন ঋণ ${data.loanCode || ''} (${formatBDT(pAmt)}) সফলভাবে ইস্যু হয়েছে।`);
        setGlobalActionMsg(`${mName} এর নামে নতুন ঋণ ${data.loanCode || ''} ইস্যু ও নগদ ব্যালেন্স সমন্বিত হয়েছে।`);
      } else {
        setModalError(data.error || 'ঋণ ইস্যু করা যায়নি।');
      }
    } catch {
      setModalError('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন।');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSaveMemberProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailMember) return;
    setProfileActionMsg('');
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/admin/members/${detailMember.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(editMemberForm),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setEditingMemberProfile(false);
        await refreshAll();
        setProfileActionMsg('গ্রাহকের প্রোফাইল ও ছবি সংরক্ষিত হয়েছে।');
      } else {
        setProfileActionMsg(data.error || 'তথ্য সংরক্ষণ করা যায়নি।');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleQuickMemberPhotoUpload = async (memberId: number, file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setEditMemberForm((prev) => ({ ...prev, photoUrl: compressed }));
      const res = await fetch(`/api/admin/members/${memberId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ photoUrl: compressed }),
      });
      if (res.ok) {
        await refreshAll();
        setProfileActionMsg('গ্রাহকের প্রোফাইল ছবি সফলভাবে আপডেট হয়েছে।');
      } else {
        setProfileActionMsg('ছবি আপলোড করা যায়নি।');
      }
    } catch {
      setProfileActionMsg('সঠিক ছবি ফাইল নির্বাচন করুন।');
    }
  };

  const handleResetMemberCreds = async (member: MemberRecord) => {
    setProfileActionMsg('');
    const res = await fetch(`/api/admin/members/${member.id}/reset-credentials`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setMemberCredReveal({
        memberNo: data.memberNo || member.member_no,
        phone: data.phone || member.phone,
        password: data.generatedPassword,
      });
      setProfileActionMsg('গ্রাহক পোর্টালের লগইন পাসওয়ার্ড তৈরি হয়েছে।');
    } else {
      setProfileActionMsg(data.error || 'পাসওয়ার্ড তৈরি করা যায়নি।');
    }
  };

  const handleSyncLoanPaid = async (loanId: number) => {
    setProfileActionMsg('');
    const res = await fetch(`/api/admin/loans/${loanId}/sync-paid`, {
      method: 'POST',
      headers: authHeaders,
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      await refreshAll();
      setProfileActionMsg(`কিস্তির যোগফল (৳${toBanglaDigits(data.paidAmount || 0)}) অনুযায়ী ঋণের হিসাব সমন্বয় হয়েছে।`);
    } else {
      setProfileActionMsg(data.error || 'সমন্বয় করা যায়নি।');
    }
  };

  const handlePaymentDecision = async (reqId: number, decision: 'approved' | 'rejected') => {
    const res = await fetch(`/api/admin/payment-requests/${reqId}/decide`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ decision }),
    });
    if (res.ok) {
      await refreshAll();
      setGlobalActionMsg(decision === 'approved' ? 'অনলাইন পেমেন্ট অনুমোদিত ও ব্যালেন্স সমন্বিত হয়েছে।' : 'পেমেন্ট অনুরোধ বাতিল হয়েছে।');
    }
  };

  const handleCreateInvestor = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    setSubmittingAction(true);
    try {
      const res = await fetch('/api/admin/investors', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          fullName: newInv.fullName,
          username: newInv.username || undefined,
          password: newInv.password || undefined,
          phone: newInv.phone,
          email: newInv.email,
          photoUrl: newInv.photoUrl || undefined,
          investedAmount: Number(newInv.investedAmount || 0),
          sharePercent: Number(newInv.sharePercent || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const createdFullName = newInv.fullName;
        setAddInvestorOpen(false);
        setCredentialReveal({
          title: `${createdFullName} — নতুন বিনিয়োগকারী লগইন তথ্য`,
          username: data.username,
          password: data.generatedPassword,
        });
        setNewInv({
          fullName: '',
          username: '',
          password: '',
          phone: '',
          email: '',
          photoUrl: '',
          investedAmount: '',
          sharePercent: '',
        });
        await refreshAll();
        setInvActionMsg(`নতুন বিনিয়োগকারী ${createdFullName} যুক্ত ও ব্যালেন্স সমন্বিত হয়েছে।`);
      } else {
        setModalError(data.error || 'বিনিয়োগকারী তৈরি করা যায়নি।');
      }
    } catch {
      setModalError('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন।');
    } finally {
      setSubmittingAction(false);
    }
  };

  const openEditInvestor = (inv: InvestorRecord) => {
    setModalError('');
    setEditInvestorTarget(inv);
    setEditInvForm({
      fullName: inv.full_name || '',
      fatherName: inv.father_name || '',
      nid: inv.nid || '',
      phone: inv.phone || '',
      email: inv.email || '',
      photoUrl: inv.photo_url || '',
    });
  };

  const handleSaveInvestorProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editInvestorTarget) return;
    setModalError('');
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/admin/investors/${editInvestorTarget.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify(editInvForm),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const targetUserId = editInvestorTarget.user_id;
        const savedName = editInvForm.fullName;
        setEditInvestorTarget(null);
        await refreshAll();
        if (targetUserId && Number(targetUserId) === Number(authUser.id)) {
          onUserUpdated?.({ fullName: savedName, photoUrl: editInvForm.photoUrl });
        }
        setInvActionMsg(`${savedName} এর প্রোফাইল তথ্য ও ছবি সফলভাবে হালনাগাদ হয়েছে।`);
      } else {
        setModalError(data.error || 'বিনিয়োগকারীর তথ্য সংরক্ষণ করা যায়নি।');
      }
    } catch {
      setModalError('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন।');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleQuickInvestorPhotoUpload = async (invId: number, file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      const res = await fetch(`/api/admin/investors/${invId}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ photoUrl: compressed }),
      });
      if (res.ok) {
        await refreshAll();
        setInvActionMsg('বিনিয়োগকারীর প্রোফাইল ছবি সফলভাবে আপডেট হয়েছে।');
      } else {
        setInvActionMsg('ছবি আপলোড করা যায়নি।');
      }
    } catch {
      setInvActionMsg('সঠিক ছবি ফাইল নির্বাচন করুন।');
    }
  };

  const handleResetInvestorCreds = async (inv: InvestorRecord) => {
    const res = await fetch(`/api/admin/investors/${inv.id}/reset-credentials`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setCredentialReveal({
        title: `${inv.full_name} — নতুন পাসওয়ার্ড`,
        username: data.username,
        password: data.generatedPassword,
      });
      await refreshAll();
      setInvActionMsg(`${inv.full_name} এর নতুন পাসওয়ার্ড তৈরি হয়েছে।`);
    }
  };

  const submitInvestorTransaction = async (
    investor: InvestorRecord,
    txType: 'deposit' | 'savings' | 'profit' | 'withdrawal',
    amount: number,
    note: string
  ): Promise<boolean> => {
    const res = await fetch(`/api/admin/investors/${investor.id}/transactions`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ txType, amount, note }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      await refreshAll();
      const typeLabel =
        txType === 'savings'
          ? 'মাসিক সঞ্চয় জমা'
          : txType === 'deposit'
          ? 'নতুন মূলধন জমা'
          : txType === 'profit'
          ? 'লভ্যাংশ বণ্টন'
          : 'লভ্যাংশ উত্তোলন';
      setInvActionMsg(`${investor.full_name} এর হিসাবে ${typeLabel} (${formatBDT(amount)}) যুক্ত ও নগদ ব্যালেন্স সমন্বিত হয়েছে।`);
      return true;
    } else {
      setModalError(data.error || 'লেনদেন যুক্ত করা যায়নি।');
      setInvActionMsg(data.error || 'লেনদেন যুক্ত করা যায়নি।');
      return false;
    }
  };

  const handleInvestorTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invTxTarget) return;
    setModalError('');
    setSubmittingAction(true);
    try {
      const ok = await submitInvestorTransaction(
        invTxTarget,
        invTxForm.txType,
        Number(invTxForm.amount),
        invTxForm.note
      );
      if (ok) {
        setInvTxTarget(null);
        setInvTxForm({ txType: 'savings', amount: '', note: '' });
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleInlineInvestorTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailInvestor) return;
    setSubmittingAction(true);
    try {
      const ok = await submitInvestorTransaction(
        detailInvestor,
        inlineInvTx.txType,
        Number(inlineInvTx.amount),
        inlineInvTx.note
      );
      if (ok) {
        setInlineInvTx({ txType: 'savings', amount: '2000', note: 'মাসিক সঞ্চয় জমা' });
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSaveInvTxEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInvTx) return;
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/admin/investor-transactions/${editingInvTx.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          txType: editingInvTx.txType,
          amount: Number(editingInvTx.amount),
          note: editingInvTx.note,
          txDate: editingInvTx.txDate,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setEditingInvTx(null);
        await refreshAll();
        setInvActionMsg(data.message || 'লেনদেন সংশোধন ও নগদ ব্যালেন্স সমন্বয় হয়েছে।');
      } else {
        setInvActionMsg(data.error || 'সংশোধন করা যায়নি।');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDeleteInvTx = async (txId: number) => {
    const res = await fetch(`/api/admin/investor-transactions/${txId}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    const data = await res.json().catch(() => ({}));
    setConfirmDeleteInvTxId(null);
    if (res.ok) {
      await refreshAll();
      setInvActionMsg(data.message || 'লেনদেনটি বাতিল করে ব্যালেন্স সমন্বয় করা হয়েছে।');
    } else {
      setInvActionMsg(data.error || 'বাতিল করা যায়নি।');
    }
  };

  const handleSaveLoanEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLoan) return;
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/admin/loans/${editingLoan.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          principalAmount: Number(editingLoan.principalAmount),
          interestRate: Number(editingLoan.interestRate),
          totalInstallments: Number(editingLoan.totalInstallments),
          frequency: editingLoan.frequency,
          purpose: editingLoan.purpose,
          notes: editingLoan.notes,
          nextDueDate: editingLoan.nextDueDate,
          status: editingLoan.status,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setEditingLoan(null);
        await refreshAll();
        setProfileActionMsg(data.message || 'ঋণের তথ্য সফলভাবে সংশোধন ও ব্যালেন্স সমন্বিত হয়েছে।');
      } else {
        setProfileActionMsg(data.error || 'ঋণ সংশোধন করা যায়নি।');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDeleteLoan = async (loanId: number) => {
    const res = await fetch(`/api/admin/loans/${loanId}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    const data = await res.json().catch(() => ({}));
    setConfirmDeleteLoanId(null);
    if (res.ok) {
      await refreshAll();
      setProfileActionMsg(data.message || 'ঋণটি স্থায়ীভাবে মুছে ফেলা হয়েছে ও ব্যালেন্স সমন্বিত হয়েছে।');
    } else {
      setProfileActionMsg(data.error || 'ঋণটি মুছে ফেলা যায়নি।');
    }
  };

  const handleSaveInstallmentEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingInstallment) return;
    setSubmittingAction(true);
    try {
      const res = await fetch(`/api/admin/installments/${editingInstallment.id}`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({
          amount: Number(editingInstallment.amount),
          paymentMethod: editingInstallment.paymentMethod,
          paidAt: editingInstallment.paidAt,
          notes: editingInstallment.notes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setEditingInstallment(null);
        await refreshAll();
        setProfileActionMsg(data.message || 'কিস্তি সংশোধন করে ঋণ ও নগদ হিসাব সমন্বয় হয়েছে।');
      } else {
        setProfileActionMsg(data.error || 'কিস্তি সংশোধন করা যায়নি।');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDeleteInstallment = async (instId: number) => {
    const res = await fetch(`/api/admin/installments/${instId}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    const data = await res.json().catch(() => ({}));
    setConfirmDeleteInstallmentId(null);
    if (res.ok) {
      await refreshAll();
      setProfileActionMsg(data.message || 'ভুল কিস্তি এন্ট্রি বাতিল ও ব্যালেন্স সমন্বয় হয়েছে।');
    } else {
      setProfileActionMsg(data.error || 'কিস্তি বাতিল করা যায়নি।');
    }
  };

  const handlePdfUpload = async (file: File | undefined) => {
    if (!file) return;
    setImportingPdf(true);
    setImportStatusMsg('');
    try {
      const raw = file.name.toLowerCase().endsWith('.pdf')
        ? await extractTextFromPdfFile(file)
        : await file.text();
      setImportRawText(raw);
      const parsed = parseLedgerTextToRows(raw, forceBijoy);
      setParsedRows(parsed.rows);
      setImportStatusMsg(
        `${toBanglaDigits(parsed.rows.length)}টি হিসাব সারি শনাক্ত হয়েছে${parsed.bijoyDetected ? ' (বিজয় → ইউনিকোড রূপান্তরিত)' : ''}।`
      );
    } catch {
      setImportStatusMsg('ফাইলটি পাঠ করা যায়নি। অনুগ্রহ করে পিডিএফ বা সিএসভি টেক্সট পরীক্ষা করুন।');
    } finally {
      setImportingPdf(false);
    }
  };

  const handleParseTextNow = () => {
    const parsed = parseLedgerTextToRows(importRawText, forceBijoy);
    setParsedRows(parsed.rows);
    setImportStatusMsg(
      `${toBanglaDigits(parsed.rows.length)}টি সারি রূপান্তরিত ও প্রস্তুত হয়েছে।`
    );
  };

  const handleCommitImport = async () => {
    if (parsedRows.length === 0) return;
    const res = await fetch('/api/admin/import-ledger', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ rows: parsedRows }),
    });
    const data = await res.json();
    if (res.ok) {
      setImportStatusMsg(
        `সফলভাবে ${toBanglaDigits(data.importedMembers)} জন সদস্য ও ${toBanglaDigits(data.importedLoans)}টি ঋণ ডাটাবেজে সংরক্ষিত হয়েছে।`
      );
      setParsedRows([]);
      setImportRawText('');
      refreshAll();
    }
  };

  const handleCreateTeamUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setTeamActionMsg('');
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(newTeamUser),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setNewTeamUser({ fullName: '', email: '', username: '', phone: '', password: '', role: 'staff' });
      setTeamActionMsg('নতুন ব্যবহারকারী অ্যাকাউন্ট সফলভাবে তৈরি হয়েছে।');
      refreshAll();
    } else {
      setTeamActionMsg(data.error || 'ব্যবহারকারী তৈরি করা যায়নি।');
    }
  };

  const handleUpdateUserRole = async (userId: number, role: string, isActive: number) => {
    setTeamActionMsg('');
    const res = await fetch(`/api/admin/users/${userId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ role, isActive }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setTeamActionMsg('ব্যবহারকারীর রোল ও স্ট্যাটাস হালনাগাদ হয়েছে।');
      refreshAll();
    } else {
      setTeamActionMsg(data.error || 'হালনাগাদ করা যায়নি।');
    }
  };

  const handleDeleteTeamUser = async (userId: number) => {
    setTeamActionMsg('');
    const res = await fetch(`/api/admin/users/${userId}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    const data = await res.json().catch(() => ({}));
    setConfirmDeleteUserId(null);
    if (res.ok) {
      setTeamActionMsg('ব্যবহারকারীকে সিস্টেম থেকে বাদ দেওয়া হয়েছে।');
      refreshAll();
    } else {
      setTeamActionMsg(data.error || 'ব্যবহারকারী বাদ দেওয়া যায়নি।');
    }
  };

  const handleChangeMyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg('');
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify(pwForm),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setPwForm({ currentPassword: '', newPassword: '' });
      setPwMsg(data.message || 'পাসওয়ার্ড পরিবর্তন সফল হয়েছে।');
    } else {
      setPwMsg(data.error || 'পাসওয়ার্ড পরিবর্তন করা যায়নি।');
    }
  };

  const handleExportCsvReport = () => {
    const header = ['ঋণ কোড', 'সদস্য নং', 'নাম', 'মোবাইল', 'এলাকা', 'আসল টাকা', 'মোট প্রদেয়', 'আদায়', 'বকেয়া', 'কিস্তি', 'অবস্থা'];
    const rows = members.map((m) => {
      const l = m.loans?.[0];
      const due = l ? Math.max(0, l.total_payable - l.paid_amount) : 0;
      return [
        l?.loan_code || '',
        m.member_no,
        m.name,
        m.phone,
        m.address || '',
        l ? String(l.principal_amount) : '0',
        l ? String(l.total_payable) : '0',
        l ? String(l.paid_amount) : '0',
        String(due),
        l ? `${l.paid_installments}/${l.total_installments}` : '0/0',
        l?.status || m.status,
      ];
    });
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surjodoy-erp-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRunSql = async (e: React.FormEvent) => {
    e.preventDefault();
    setSqlError('');
    const res = await fetch('/api/superadmin/sql', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ query: sqlQuery }),
    });
    const data = await res.json();
    if (!res.ok) {
      setSqlError(data.error || 'SQL Error');
      setSqlRows([]);
    } else {
      setSqlRows(data.rows || []);
    }
  };

  const handleDownloadBackup = async () => {
    const res = await fetch('/api/superadmin/backup', { headers: authHeaders });
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `surjodoy-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAddOtherLedger = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/other-ledger', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        entryType: newOtherEntry.entryType,
        entryMonth: newOtherEntry.entryMonth,
        description: newOtherEntry.description,
        amount: Number(newOtherEntry.amount),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setNewOtherEntry({ ...newOtherEntry, description: '', amount: '' });
      await refreshAll();
      setLedgerActionMsg('নতুন আয়/ব্যয় এন্ট্রি যুক্ত ও নগদ ব্যালেন্স সমন্বয় হয়েছে।');
    } else {
      setLedgerActionMsg(data.error || 'এন্ট্রি যুক্ত করা যায়নি।');
    }
  };

  const handleSaveLedgerEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLedgerRow) return;
    const res = await fetch(`/api/admin/other-ledger/${editingLedgerRow.id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({
        entryMonth: editingLedgerRow.entryMonth,
        description: editingLedgerRow.description,
        amount: Number(editingLedgerRow.amount),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setEditingLedgerRow(null);
      await refreshAll();
      setLedgerActionMsg(data.message || 'হিসাব সংশোধন ও নগদ ব্যালেন্স সমন্বয় হয়েছে।');
    } else {
      setLedgerActionMsg(data.error || 'সংশোধন করা যায়নি।');
    }
  };

  const handleDeleteLedgerEntry = async (id: number) => {
    const res = await fetch(`/api/admin/other-ledger/${id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    const data = await res.json().catch(() => ({}));
    setConfirmDeleteLedgerId(null);
    if (res.ok) {
      await refreshAll();
      setLedgerActionMsg(data.message || 'ভুল এন্ট্রিটি মুছে ফেলা হয়েছে ও ব্যালেন্স সমন্বয় হয়েছে।');
    } else {
      setLedgerActionMsg(data.error || 'মুছে ফেলা যায়নি।');
    }
  };

  const handleSaveFounderSaving = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!founderSavingModal) return;
    setSavingFounderRow(true);
    try {
      const url = founderSavingModal.id
        ? `/api/admin/founder-savings/${founderSavingModal.id}`
        : '/api/admin/founder-savings';
      const method = founderSavingModal.id ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: authHeaders,
        body: JSON.stringify({
          month: founderSavingModal.month,
          faysal: Number(founderSavingModal.faysal || 0),
          noman: Number(founderSavingModal.noman || 0),
          tajul: Number(founderSavingModal.tajul || 0),
          ikbal: Number(founderSavingModal.ikbal || 0),
          mikail: Number(founderSavingModal.mikail || 0),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFounderSavingModal(null);
        await refreshAll();
        setLedgerActionMsg(data.message || 'উদ্যোক্তাদের মাসিক সঞ্চয় সংরক্ষিত ও নগদ ব্যালেন্স সমন্বয় হয়েছে।');
      } else {
        setLedgerActionMsg(data.error || 'সঞ্চয় সংরক্ষণ করা যায়নি।');
      }
    } finally {
      setSavingFounderRow(false);
    }
  };

  const handleSaveCms = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setCmsSaving(true);
    setCmsSaveMsg('');
    try {
      const res = await fetch('/api/admin/site-content', {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify(cmsContent),
      });
      const data = await res.json();
      if (!res.ok) {
        setCmsSaveMsg(data.error || 'সাইট কন্টেন্ট সংরক্ষণ করা যায়নি।');
      } else {
        if (data.content) setCmsContent(data.content);
        setCmsSaveMsg('হোমপেইজের সকল তথ্য ও ছবি সফলভাবে সংরক্ষিত হয়েছে।');
        refreshAll();
      }
    } catch {
      setCmsSaveMsg('সার্ভার সংযোগে ত্রুটি হয়েছে।');
    } finally {
      setCmsSaving(false);
    }
  };

  const readImageFileToDataUrl = (file: File, onLoaded: (dataUrl: string) => void) => {
    if (file.size > 2 * 1024 * 1024) {
      setCmsSaveMsg('ছবির সাইজ ২ মেগাবাইটের কম হতে হবে।');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLoaded(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const pendingPayments = (overview?.pendingRequests || []).filter((p) => p.status === 'pending');

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: typeof LayoutDashboard;
    superOnly?: boolean;
    adminOnly?: boolean;
  }> = [
    { id: 'overview', label: 'ড্যাশবোর্ড', icon: LayoutDashboard },
    { id: 'members', label: 'গ্রাহক ও কিস্তি', icon: Users },
    { id: 'payments', label: `অনলাইন পেমেন্ট (${toBanglaDigits(pendingPayments.length)})`, icon: CreditCard },
    { id: 'investors', label: 'উদ্যোক্তা ও পুঁজি', icon: Wallet },
    { id: 'ledger', label: 'আয়-ব্যয় ও সঞ্চয়', icon: Database },
    { id: 'import', label: 'বিজয় / PDF ইম্পোর্ট', icon: FileSpreadsheet },
    { id: 'reports', label: 'রিপোর্ট ও প্রিন্ট', icon: FileText },
    { id: 'audit', label: 'কার্যবিবরণী লগ', icon: Activity },
    { id: 'cms', label: 'সাইট কন্টেন্ট (CMS)', icon: Globe, adminOnly: true },
    { id: 'roles', label: 'টিম ও এক্সেস', icon: ShieldCheck, adminOnly: true },
    { id: 'sql', label: 'ডাটাবেজ ও সিস্টেম', icon: Terminal, superOnly: true },
  ];

  const periodCollected =
    dashPeriod === 'today'
      ? overview?.summary.todayCollected || 0
      : dashPeriod === '7d'
      ? overview?.summary.last7DaysCollected || 0
      : dashPeriod === 'month'
      ? overview?.summary.thisMonthCollected || 0
      : overview?.summary.totalCollected || 0;

  const periodDisbursed =
    dashPeriod === 'today'
      ? overview?.summary.todayDisbursed || 0
      : dashPeriod === '7d'
      ? overview?.summary.last7DaysDisbursed || 0
      : dashPeriod === 'month'
      ? overview?.summary.thisMonthDisbursed || 0
      : overview?.summary.totalDisbursed || 0;

  const netOtherLedger =
    (overview?.summary.otherIncomeTotal || 0) - (overview?.summary.otherExpenseTotal || 0);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:static inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between">
          <button type="button" onClick={onBackHome} className="flex items-center gap-2.5 text-left">
            <img
              src="/assets/aistudio/app-icon-favicon_77865b28.svg"
              alt="সূর্যোদয়"
              className="w-8 h-8 rounded-lg object-contain"
            />
            <div>
              <div className="text-sm font-bold text-[#0B5D38] leading-tight">সূর্যোদয় প্রকল্প</div>
              <div className="text-[11px] text-slate-500">বন্দর, নারায়ণগঞ্জ · ERP</div>
            </div>
          </button>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems
            .filter(
              (item) => (!item.superOnly || isSuperadmin) && (!item.adminOnly || isAdminAccess)
            )
            .map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#0B5D38] text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center gap-2.5">
            <AvatarImg src={authUser.photoUrl} name={authUser.fullName} sizeClass="w-9 h-9" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">{authUser.fullName}</div>
              <div className="text-[11px] text-slate-500 truncate">
                {authUser.role === 'superadmin' || authUser.role === 'admin'
                  ? 'এডমিন'
                  : authUser.role === 'staff'
                  ? 'স্টাফ'
                  : 'ভিউয়ার'}
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onBackHome}
              className="flex-1 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              গ্রাহক সাইট
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
              aria-label="লগআউট"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="no-print h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg border border-slate-200"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-slate-500 flex items-center gap-2 truncate">
              <span>সূর্যোদয়</span>
              <span>/</span>
              <span className="font-semibold text-slate-900 truncate">
                {navItems.find((n) => n.id === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              আয়-ব্যয় খাতা
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              রিপোর্ট
            </button>
            {canMutate && (
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setAddMemberOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                নতুন গ্রাহক
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
          {dataLoadError && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-red-800">
              <span>{dataLoadError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={refreshAll}
                  className="px-3 py-1.5 bg-white border border-red-200 rounded-lg font-semibold hover:bg-red-100"
                >
                  পুনরায় চেষ্টা করুন
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-3 py-1.5 bg-red-700 text-white rounded-lg font-semibold hover:bg-red-800"
                >
                  পুনরায় সাইন-ইন
                </button>
              </div>
            </div>
          )}
          {globalActionMsg && (
            <div className="no-print bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs font-semibold text-[#0B5D38]">
              <span>{globalActionMsg}</span>
              <button
                type="button"
                onClick={() => setGlobalActionMsg('')}
                className="p-1 text-emerald-700 hover:text-emerald-950 rounded"
                aria-label="বার্তা বন্ধ করুন"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {loadingData && !overview ? (
            <div className="p-10 text-center text-sm text-slate-500">তথ্য লোড হচ্ছে...</div>
          ) : null}

          {/* TAB 1: EXECUTIVE ERP OVERVIEW */}
          {activeTab === 'overview' && overview && (
            <div className="space-y-6">
              {/* Executive Title & Period Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">
                    সূর্যোদয় ক্ষুদ্রঋণ — লাইভ ফাইন্যান্স ড্যাশবোর্ড
                  </h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    প্রকল্পের মোট পুঁজি, কিস্তি আদায়, মাঠ বকেয়া ও আয়-ব্যয়ের সমন্বিত হিসাব (বন্দর, নারায়ণগঞ্জ)
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg self-start">
                  {(
                    [
                      { id: 'all', label: 'সব সময়' },
                      { id: 'month', label: 'চলতি মাস' },
                      { id: '7d', label: '৭ দিন' },
                      { id: 'today', label: 'আজকে' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setDashPeriod(p.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                        dashPeriod === p.id
                          ? 'bg-[#0B5D38] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Row 1: 3 Featured Financial Balance Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="bg-[#0B5D38] text-white rounded-xl p-5 flex flex-col justify-between">
                  <div>
                    <div className="text-xs text-emerald-100 font-medium">
                      প্রকল্পের মোট পুঁজি ও তহবিল (মূলধন + সঞ্চয়)
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums mt-2">
                      {formatBDT(overview.summary.totalInvestorCapital)}
                    </div>
                  </div>
                  <div className="text-[11px] text-emerald-100/90 mt-3 pt-3 border-t border-emerald-700/70 font-mono tabular-nums">
                    মূলধন {formatBDT(overview.summary.initialCapital || 0)} + মাসিক সঞ্চয়{' '}
                    {formatBDT(overview.summary.totalSavings || 0)}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
                  <div>
                    <div className="text-xs text-slate-500 font-medium">
                      {dashPeriod === 'all'
                        ? 'মোট কিস্তি আদায় (Cash & MFS)'
                        : dashPeriod === 'month'
                        ? 'চলতি মাসের কিস্তি আদায়'
                        : dashPeriod === '7d'
                        ? 'সর্বশেষ ৭ দিনের কিস্তি আদায়'
                        : 'আজকের কিস্তি আদায়'}
                    </div>
                    <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#0B5D38] mt-2">
                      {formatBDT(periodCollected)}
                    </div>
                    {dashPeriod === 'all' &&
                      overview.reconciliationIssues &&
                      overview.reconciliationIssues.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const issue = overview.reconciliationIssues?.[0];
                            const target = issue ? members.find((m) => m.id === issue.memberId) : null;
                            if (target) openMemberProfile(target);
                          }}
                          className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded px-2 py-1 text-left"
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                          <span>
                            রসিদ যোগফল {formatBDT(overview.summary.installmentCollectedTotal || 0)} ·{' '}
                            {overview.reconciliationIssues[0].loanCode}-এ{' '}
                            {formatBDT(Math.abs(overview.reconciliationIssues[0].diff))} পার্থক্য (দেখুন)
                          </span>
                        </button>
                      )}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                    <span className="flex items-center gap-1.5">
                      <span>হাতে নগদ ব্যালেন্স:</span>
                      <strong className={(overview.summary.currentBalance || 0) < 0 ? 'text-red-700' : 'text-[#0B5D38]'}>
                        {(overview.summary.currentBalance || 0) < 0 ? '-' : ''}
                        {formatBDT(Math.abs(overview.summary.currentBalance || 0))}
                      </strong>
                      <button
                        type="button"
                        onClick={() => setShowCashAudit((v) => !v)}
                        className="font-sans text-[10px] font-semibold text-sky-700 hover:underline whitespace-nowrap"
                      >
                        {showCashAudit ? 'লুকান' : 'হিসাব বিশ্লেষণ'}
                      </button>
                    </span>
                    <span>সর্বমোট: {formatBDT(overview.summary.totalCollected)}</span>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
                  <div>
                    <div className="text-xs text-slate-500 font-medium">মাঠে অবশিষ্ট বকেয়া পাওনা</div>
                    <div className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-[#F58220] mt-2">
                      {formatBDT(overview.summary.totalDue)}
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-3 pt-3 border-t border-slate-100 flex items-center justify-between font-mono tabular-nums">
                    <span>
                      {dashPeriod === 'all' ? 'মোট বিতরণ' : 'এই সময়ের বিতরণ'}: {formatBDT(periodDisbursed)}
                    </span>
                    <span>মুনাফাসহ: {formatBDT(overview.summary.totalPayable)}</span>
                  </div>
                </div>
              </div>

              {showCashAudit && (() => {
                const cap = overview.summary.totalInvestorCapital || 0;
                const col = overview.summary.totalCollected || 0;
                const inc = overview.summary.otherIncomeTotal || 0;
                const disb = overview.summary.totalDisbursed || 0;
                const exp = overview.summary.otherExpenseTotal || 0;
                const profW = overview.summary.totalProfitWithdrawn || 0;
                const cur = overview.summary.currentBalance || 0;
                const openingAdj = cur - (cap + col + inc - disb - exp - profW);
                return (
                  <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-slate-900">বর্তমান হাতে নগদ ব্যালেন্স সমন্বয় বিশ্লেষণ</h3>
                        <p className="text-[11px] text-slate-500">
                          নতুন ঋণ বিতরণ, কিস্তি আদায়, উদ্যোক্তা সঞ্চয় বা আয়-ব্যয় পরিবর্তনের সাথে সাথে এই নগদ ব্যালেন্স স্বয়ংক্রিয়ভাবে সমন্বিত হয়
                        </p>
                      </div>
                      <div className={`font-mono tabular-nums text-base font-bold ${cur < 0 ? 'text-red-700' : 'text-[#0B5D38]'}`}>
                        {cur < 0 ? '-' : ''}
                        {formatBDT(Math.abs(cur))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 pt-2 border-t border-slate-100">
                      <div>
                        <div className="text-[11px] text-slate-500">(+) মূলধন ও সঞ্চয়</div>
                        <div className="font-mono tabular-nums font-bold text-[#0B5D38] mt-0.5">+{formatBDT(cap)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">(+) কিস্তি আদায়</div>
                        <div className="font-mono tabular-nums font-bold text-[#0B5D38] mt-0.5">+{formatBDT(col)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">(+) অন্যান্য আয়</div>
                        <div className="font-mono tabular-nums font-bold text-[#0B5D38] mt-0.5">+{formatBDT(inc)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">(-) ঋণ বিতরণ</div>
                        <div className="font-mono tabular-nums font-bold text-red-700 mt-0.5">-{formatBDT(disb)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">(-) অন্যান্য ব্যয়</div>
                        <div className="font-mono tabular-nums font-bold text-red-700 mt-0.5">-{formatBDT(exp)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">(-) লভ্যাংশ উত্তোলন</div>
                        <div className="font-mono tabular-nums font-bold text-red-700 mt-0.5">-{formatBDT(profW)}</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">প্রারম্ভিক সমন্বয়</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-700 mt-0.5">
                          {openingAdj >= 0 ? '+' : '-'}
                          {formatBDT(Math.abs(openingAdj))}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Row 2: 3 Cycle & Forecast Summary Cards */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">অন্যান্য আয়-ব্যয় ও মুনাফা</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('ledger')}
                      className="text-[11px] font-semibold text-[#0B5D38] hover:underline"
                    >
                      খাতা দেখুন
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-slate-500">অন্যান্য আয় (ফর্ম ও চার্জ)</div>
                      <div className="font-mono tabular-nums font-bold text-[#0B5D38] mt-0.5">
                        +{formatBDT(overview.summary.otherIncomeTotal || 0)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">অন্যান্য ব্যয় (অফিস ও খরচ)</div>
                      <div className="font-mono tabular-nums font-bold text-red-700 mt-0.5">
                        -{formatBDT(overview.summary.otherExpenseTotal || 0)}
                      </div>
                    </div>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">সম্পন্ন ঋণ হতে অর্জিত মুনাফা</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatBDT(overview.summary.completedProfitNote || 0)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">আয়-ব্যয় খাতের নিট স্থিতি</span>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          netOtherLedger >= 0 ? 'text-[#0B5D38]' : 'text-red-700'
                        }`}
                      >
                        {netOtherLedger >= 0 ? '+' : '-'}
                        {formatBDT(Math.abs(netOtherLedger))}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">আগামী মাসের আদায় প্রাক্কলন</h3>
                    <span className="text-[11px] font-mono text-slate-400">২০% ঝুঁকি সমন্বিত</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-slate-500">সম্ভাব্য কিস্তি আদায়</div>
                      <div className="font-mono tabular-nums font-bold text-[#0B5D38] mt-0.5">
                        {formatBDT(overview.summary.nextMonthExpectedCollection || 0)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">সম্ভাব্য ঝুঁকি (২০%)</div>
                      <div className="font-mono tabular-nums font-bold text-red-700 mt-0.5">
                        -{formatBDT(overview.summary.nextMonthEstimatedRisk || 0)}
                      </div>
                    </div>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">পূর্বের অবশিষ্ট নগদ (+)</span>
                      <span
                        className={`font-mono tabular-nums font-semibold ${
                          (overview.summary.currentBalance || 0) < 0 ? 'text-red-700' : 'text-slate-900'
                        }`}
                      >
                        {(overview.summary.currentBalance || 0) < 0 ? '-' : ''}
                        {formatBDT(Math.abs(overview.summary.currentBalance || 0))}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">নতুন লোন প্রদানযোগ্য তহবিল</span>
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          (overview.summary.nextMonthLoanableAmount || 0) < 0 ? 'text-red-700' : 'text-[#F58220]'
                        }`}
                      >
                        {(overview.summary.nextMonthLoanableAmount || 0) < 0 ? '-' : ''}
                        {formatBDT(Math.abs(overview.summary.nextMonthLoanableAmount || 0))}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">ঋণ ও সদস্য পোর্টফোলিও</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('members')}
                      className="text-[11px] font-semibold text-[#0B5D38] hover:underline"
                    >
                      তালিকা দেখুন
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-slate-500">সর্বমোট ঋণ হিসাব</div>
                      <div className="font-mono tabular-nums text-lg font-bold text-slate-900 mt-0.5">
                        {toBanglaDigits(overview.summary.totalLoans || 0)}টি
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">অপেক্ষমাণ অনলাইন পেমেন্ট</div>
                      <div className="font-mono tabular-nums text-lg font-bold text-[#F58220] mt-0.5">
                        {toBanglaDigits(pendingPayments.length)}টি
                      </div>
                    </div>
                  </div>
                  <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[#0B5D38]">চলমান: {toBanglaDigits(overview.summary.activeLoans)}টি</span>
                    <span className="text-sky-700">পরিশোধিত: {toBanglaDigits(overview.summary.closedLoans)}টি</span>
                    <span className="text-red-700">বিলম্বিত: {toBanglaDigits(overview.summary.overdueLoans || 0)}টি</span>
                  </div>
                </div>
              </div>

              {/* Row 3: Charts Row */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                  <CashflowChart data={overview.monthlySeries} />
                </div>
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">ঋণ পোর্টফোলিও অবস্থা</h3>
                    <p className="text-xs text-slate-500 mt-0.5 mb-5">চলমান, পরিশোধিত এবং বকেয়া ঋণের অনুপাত</p>
                  </div>
                  <PortfolioDonutChart
                    activeLoans={overview.summary.activeLoans || 0}
                    closedLoans={overview.summary.closedLoans || 0}
                    overdueLoans={overview.summary.overdueLoans || 0}
                  />
                </div>
              </div>

              {/* Row 3B: Fund Utilization & Recovery Progress Graph */}
              <div className="bg-white border border-slate-200 rounded-xl p-6">
                <FundUtilizationChart
                  totalCapital={overview.summary.totalInvestorCapital || 0}
                  totalDisbursed={overview.summary.totalDisbursed || 0}
                  totalPayable={overview.summary.totalPayable || 0}
                  totalCollected={overview.summary.totalCollected || 0}
                  totalDue={overview.summary.totalDue || 0}
                  currentBalance={overview.summary.currentBalance || 0}
                />
              </div>

              {/* Row 3C: Payment Method & Other Income/Expense Monthly Analytics */}
              <PaymentMethodAndLedgerChart
                paymentMethodStats={overview.paymentMethodStats || []}
                otherLedgerMonthlySeries={overview.otherLedgerMonthlySeries || []}
              />

              {/* Row 4: Founders Capital Split & Field Collector Performance */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">উদ্যোক্তাদের মূলধন ও সঞ্চয় বণ্টন</h3>
                      <p className="text-xs text-slate-500 mt-0.5">৫ জন উদ্যোক্তার মোট বিনিয়োগ ও সঞ্চয় অংশ</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('investors')}
                      className="text-xs font-semibold text-[#0B5D38] hover:underline"
                    >
                      বিস্তারিত
                    </button>
                  </div>
                  <FounderCapitalBarChart investors={investors} />
                </div>

                <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">মাঠভিত্তিক কিস্তি আদায় সারসংক্ষেপ</h3>
                      <p className="text-xs text-slate-500 mt-0.5">আদায়কারী ও মাঠ কর্মকর্তাদের মোট আদায়ের হিসাব</p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5">আদায়কারী / কর্মকর্তা</th>
                          <th className="px-4 py-2.5 text-right">কিস্তি সংখ্যা</th>
                          <th className="px-4 py-2.5 text-right">মোট আদায়</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(overview.collectorStats || []).map((col) => (
                          <tr key={col.collector} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-semibold text-slate-800">{col.collector}</td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                              {toBanglaDigits(col.installmentCount)}টি
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold text-[#0B5D38]">
                              {formatBDT(col.totalCollected)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Recent Installments & Pending Approvals */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">সাম্প্রতিক কিস্তি আদায়</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('members')}
                      className="text-xs text-[#0B5D38] font-semibold hover:underline"
                    >
                      সবগুলো দেখুন
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5">সদস্য</th>
                          <th className="px-4 py-2.5">রসিদ</th>
                          <th className="px-4 py-2.5">তারিখ</th>
                          <th className="px-4 py-2.5 text-right">পরিমাণ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {overview.recentInstallments.map((ins) => {
                          const matchedMember = members.find((m) => m.id === ins.member_id);
                          return (
                            <tr key={ins.id} className="hover:bg-slate-50">
                              <td className="px-4 py-2.5">
                                <button
                                  type="button"
                                  onClick={() => matchedMember && openMemberProfile(matchedMember)}
                                  className="font-semibold text-slate-900 hover:text-[#0B5D38] hover:underline text-left"
                                >
                                  {ins.member_name}
                                </button>
                                <div className="text-[11px] font-mono text-slate-500">
                                  {ins.member_no} · {toBanglaDigits(ins.installment_no)} তম কিস্তি
                                </div>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-slate-600">{ins.receipt_no}</td>
                              <td className="px-4 py-2.5 text-slate-600">{formatBanglaDate(ins.paid_at)}</td>
                              <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0B5D38]">
                                {formatBDT(ins.amount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">অপেক্ষমাণ অনলাইন পেমেন্ট</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('payments')}
                      className="text-xs text-[#F58220] font-semibold hover:underline"
                    >
                      অনুমোদন প্যানেল
                    </button>
                  </div>
                  <div className="p-4 space-y-3">
                    {pendingPayments.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-6">কোনো অপেক্ষমাণ পেমেন্ট অনুরোধ নেই।</p>
                    ) : (
                      pendingPayments.map((pr) => (
                        <div key={pr.id} className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                          <div className="flex justify-between">
                            <span className="font-semibold text-slate-900">
                              {pr.member_name} ({pr.member_no})
                            </span>
                            <span className="font-mono tabular-nums font-bold text-[#0B5D38]">{formatBDT(pr.amount)}</span>
                          </div>
                          <div className="text-slate-600 font-mono">
                            {pr.method.toUpperCase()} · {pr.sender_phone} · TrxID: {pr.trx_id}
                          </div>
                          {canMutate && (
                            <div className="flex gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => handlePaymentDecision(pr.id, 'approved')}
                                className="flex-1 py-1.5 bg-[#0B5D38] text-white font-semibold rounded-md hover:bg-[#074227]"
                              >
                                অনুমোদন
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePaymentDecision(pr.id, 'rejected')}
                                className="px-3 py-1.5 bg-red-50 text-red-700 font-semibold rounded-md hover:bg-red-100"
                              >
                                বাতিল
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: MEMBERS & KISTI MANAGEMENT */}
          {activeTab === 'members' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative flex-1 min-w-[240px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => {
                      setMemberSearch(e.target.value);
                      setMemberPage(1);
                    }}
                    placeholder="ঋণ আইডি (J1/25), সদস্য নং (SRJ-001), নাম, এলাকা বা মোবাইল..."
                    className="w-full pl-9 pr-4 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'all', label: `সকল (${toBanglaDigits(members.length)})` },
                      { id: 'active', label: 'চলমান' },
                      { id: 'repeat', label: 'পুনরায় ঋণ (২+)' },
                      { id: 'overdue', label: 'বকেয়া' },
                      { id: 'completed', label: 'পরিশোধিত' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        setMemberFilter(f.id);
                        setMemberPage(1);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        memberFilter === f.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3 font-semibold">সদস্য ও ইউজার টাইপ</th>
                        <th className="px-4 py-3 font-semibold">ঋণ ও কিস্তি অগ্রগতি</th>
                        <th className="px-4 py-3 font-semibold text-right">মোট প্রদেয়</th>
                        <th className="px-4 py-3 font-semibold text-right">আদায়</th>
                        <th className="px-4 py-3 font-semibold text-right">বকেয়া</th>
                        <th className="px-4 py-3 font-semibold text-right">কার্যক্রম</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {pagedMembers.map((m) => {
                        const loansList = m.loans || [];
                        const activeLoan = loansList.find((l) => l.status !== 'closed') || loansList[0];
                        const due = activeLoan ? Math.max(0, activeLoan.total_payable - activeLoan.paid_amount) : 0;
                        const userType = getMemberUserType(m);
                        return (
                          <tr key={m.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => openMemberProfile(m)}
                                  className="shrink-0 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0B5D38]/30"
                                  title="গ্রাহক প্রোফাইল দেখুন"
                                >
                                  <AvatarImg src={m.photo_url} name={m.name} sizeClass="w-9 h-9" />
                                </button>
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openMemberProfile(m)}
                                      className="font-semibold text-slate-900 hover:text-[#0B5D38] hover:underline text-left"
                                    >
                                      {m.name}
                                    </button>
                                    <span className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded ${userType.toneClass}`}>
                                      {userType.label}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                    {m.member_no} · {toBanglaDigits(m.phone)} {m.address ? `· ${m.address}` : ''}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {activeLoan ? (
                                <div>
                                  <div className="font-mono text-slate-800">
                                    <span className="font-semibold text-[#0B5D38]">{activeLoan.loan_code}</span> ·{' '}
                                    <strong>
                                      {toBanglaDigits(activeLoan.paid_installments)}/
                                      {toBanglaDigits(activeLoan.total_installments)}
                                    </strong>{' '}
                                    কিস্তি · বিতরণ {formatBanglaDate(activeLoan.start_date)}
                                  </div>
                                  {activeLoan.notes ? (
                                    <div className="text-[11px] text-amber-700 mt-0.5 line-clamp-1">{activeLoan.notes}</div>
                                  ) : (
                                    <div className="text-[11px] text-slate-500">
                                      আসল {formatBDT(activeLoan.principal_amount)} · পরবর্তী:{' '}
                                      {activeLoan.status === 'closed' ? 'পরিশোধিত' : formatBanglaDate(activeLoan.next_due_date)}
                                      {loansList.length > 1 ? ` · মোট ${toBanglaDigits(loansList.length)}টি ঋণ` : ''}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">কোনো ঋণ নেই</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                              {activeLoan ? formatBDT(activeLoan.total_payable) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#0B5D38]">
                              {activeLoan ? formatBDT(activeLoan.paid_amount) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-orange-700">
                              {activeLoan ? formatBDT(due) : '—'}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openMemberProfile(m)}
                                  className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
                                >
                                  প্রোফাইল
                                </button>
                                {canMutate && activeLoan && activeLoan.status !== 'closed' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModalError('');
                                      setCollectTarget({ member: m, loan: activeLoan });
                                      setCollectAmount(String(activeLoan.installment_amount));
                                      setCollectTrxId('');
                                      setCollectNotes('');
                                    }}
                                    className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-md whitespace-nowrap"
                                  >
                                    কিস্তি আদায়
                                  </button>
                                )}
                                {canMutate && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModalError('');
                                      setIssueLoanMember(m);
                                    }}
                                    className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-md whitespace-nowrap"
                                    title="এই গ্রাহকের নামে নতুন বা পুনরায় ঋণ ইস্যু করুন"
                                  >
                                    + নতুন ঋণ
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    const trackKey = activeLoan?.loan_code || m.member_no;
                                    const url = `${window.location.origin}/?track=${encodeURIComponent(trackKey)}`;
                                    navigator.clipboard.writeText(url);
                                    setCopiedMemberNo(m.member_no);
                                    setTimeout(() => setCopiedMemberNo(''), 2000);
                                  }}
                                  className="px-2 py-1.5 text-[11px] text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                                  title="ট্র্যাকিং লিংক কপি"
                                >
                                  {copiedMemberNo === m.member_no ? (
                                    <Check className="w-3.5 h-3.5 text-[#0B5D38]" />
                                  ) : (
                                    <Copy className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPrintData({
                                      member: m,
                                      loan: activeLoan,
                                      allLoans: m.loans || [],
                                      installment: m.recentInstallments?.[0],
                                      allInstallments: m.recentInstallments,
                                    })
                                  }
                                  className="px-2 py-1.5 text-[11px] text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                                  title="প্রিন্ট রসিদ ও পাসবুক"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Bar */}
                {totalMemberPages > 1 && (
                  <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
                    <div>
                      মোট {toBanglaDigits(filteredMembers.length)}টি হিসাবের মধ্যে পাতা{' '}
                      <strong className="font-mono">{toBanglaDigits(safeMemberPage)}</strong> /{' '}
                      <strong className="font-mono">{toBanglaDigits(totalMemberPages)}</strong>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeMemberPage <= 1}
                        onClick={() => setMemberPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 bg-white border border-slate-300 rounded-md disabled:opacity-40"
                      >
                        পূর্ববর্তী
                      </button>
                      <button
                        type="button"
                        disabled={safeMemberPage >= totalMemberPages}
                        onClick={() => setMemberPage((p) => Math.min(totalMemberPages, p + 1))}
                        className="px-3 py-1.5 bg-white border border-slate-300 rounded-md disabled:opacity-40"
                      >
                        পরবর্তী
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: ONLINE PAYMENTS */}
          {activeTab === 'payments' && overview && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">অনলাইন পেমেন্ট রিকোয়েস্ট ব্যবস্থাপনা</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">গ্রাহক ও ঋণ</th>
                      <th className="px-4 py-3">মাধ্যম / প্রেরক</th>
                      <th className="px-4 py-3">TrxID</th>
                      <th className="px-4 py-3 text-right">টাকা</th>
                      <th className="px-4 py-3">অবস্থা</th>
                      <th className="px-4 py-3 text-right">সিদ্ধান্ত</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {overview.pendingRequests.map((pr) => (
                      <tr key={pr.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{pr.member_name}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {pr.member_no} · {pr.loan_code}
                          </div>
                        </td>
                        <td className="px-4 py-3 uppercase">
                          {pr.method} · <span className="font-mono">{pr.sender_phone}</span>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold">{pr.trx_id}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                          {formatBDT(pr.amount)}
                        </td>
                        <td className="px-4 py-3 font-semibold">
                          {pr.status === 'pending' ? (
                            <span className="text-amber-700">অপেক্ষমাণ</span>
                          ) : pr.status === 'approved' ? (
                            <span className="text-[#0B5D38]">অনুমোদিত</span>
                          ) : (
                            <span className="text-red-700">বাতিল</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {pr.status === 'pending' && canMutate ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => handlePaymentDecision(pr.id, 'approved')}
                                className="px-3 py-1 bg-[#0B5D38] text-white rounded-md font-semibold"
                              >
                                অনুমোদন
                              </button>
                              <button
                                type="button"
                                onClick={() => handlePaymentDecision(pr.id, 'rejected')}
                                className="px-3 py-1 bg-red-50 text-red-700 rounded-md font-semibold"
                              >
                                বাতিল
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-400">{pr.reviewed_by || '—'}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 4: INVESTORS */}
          {activeTab === 'investors' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">বিনিয়োগকারী প্রোফাইল ও মূলধন বণ্টন</h2>
                  <p className="text-xs text-slate-500">
                    প্রতিটি বিনিয়োগকারীর জন্য আলাদা ইউজারনেম ও পাসওয়ার্ড তৈরি করে দিন; পরে তাঁরা ইমেইল, ফোন ও ছবি আপডেট করতে পারবেন।
                  </p>
                </div>
                {['superadmin', 'admin'].includes(authUser.role) && (
                  <button
                    type="button"
                    onClick={() => {
                      setModalError('');
                      setAddInvestorOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    নতুন বিনিয়োগকারী
                  </button>
                )}
              </div>

              {credentialReveal && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1 text-xs">
                    <div className="font-bold text-emerald-950">{credentialReveal.title}</div>
                    <div className="font-mono text-emerald-900">
                      ইউজারনেম: <strong>{credentialReveal.username}</strong> · পাসওয়ার্ড:{' '}
                      <strong>{credentialReveal.password}</strong>
                    </div>
                    <div className="text-emerald-700">নিরাপত্তার জন্য এই পাসওয়ার্ডটি সংরক্ষণ করে বিনিয়োগকারীকে প্রদান করুন।</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCredentialReveal(null)}
                    className="px-3 py-1.5 text-xs bg-white border border-emerald-300 rounded-lg text-emerald-900"
                  >
                    বন্ধ করুন
                  </button>
                </div>
              )}

              {invActionMsg && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-[#0B5D38] flex items-center justify-between">
                  <span>{invActionMsg}</span>
                  <button type="button" onClick={() => setInvActionMsg('')} className="text-emerald-700">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {otherLedger?.founderMonthlySavings?.length ? (
                <FounderMonthlySavingsChart rows={otherLedger.founderMonthlySavings} />
              ) : null}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {investors.map((inv) => (
                  <div key={inv.id} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingInvTx(null);
                              setInvActionMsg('');
                              setDetailInvestor(inv);
                            }}
                            className="rounded-full focus:outline-none focus:ring-2 focus:ring-[#0B5D38]/30"
                            title="উদ্যোক্তার সম্পূর্ণ প্রোফাইল ও হিস্ট্রি দেখুন"
                          >
                            <AvatarImg src={inv.photo_url} name={inv.full_name} sizeClass="w-12 h-12" />
                          </button>
                          {['superadmin', 'admin'].includes(authUser.role) && (
                            <label
                              title="বিনিয়োগকারীর ছবি পরিবর্তন করুন"
                              className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#0B5D38] text-white flex items-center justify-center border-2 border-white shadow-xs cursor-pointer hover:bg-[#074227]"
                            >
                              <Camera className="w-3 h-3" />
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => handleQuickInvestorPhotoUpload(inv.id, e.target.files?.[0])}
                              />
                            </label>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-mono text-slate-500">
                            {inv.investor_code} · @{inv.username}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingInvTx(null);
                              setInvActionMsg('');
                              setDetailInvestor(inv);
                            }}
                            className="text-base font-bold text-slate-900 hover:text-[#0B5D38] hover:underline text-left truncate block max-w-full"
                          >
                            {inv.full_name}
                          </button>
                          <div className="text-xs text-slate-500">
                            {inv.father_name ? `পিতা: ${inv.father_name}` : ''}
                            {inv.nid ? ` · NID: ${toBanglaDigits(inv.nid)}` : ''}
                          </div>
                          <div className="text-xs text-slate-500 truncate">
                            {inv.phone ? toBanglaDigits(inv.phone) : 'ফোন যুক্ত হয়নি'} ·{' '}
                            {inv.email || 'ইমেইল যুক্ত হয়নি'}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-sm font-bold text-[#0B5D38] shrink-0">
                        {toBanglaDigits(inv.share_percent)}% শেয়ার
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-200 text-xs">
                      <div>
                        <div className="text-slate-500">প্রাথমিক মূলধন</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-800 mt-0.5">
                          {formatBDT(inv.initial_capital || inv.invested_amount)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">মাসিক সঞ্চয়</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-800 mt-0.5">
                          {formatBDT(inv.monthly_savings || 0)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">মোট পুঁজি</div>
                        <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                          {formatBDT(inv.invested_amount)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500">আনুপাতিক মুনাফা</div>
                        <div className="font-mono tabular-nums font-bold text-[#0B5D38] mt-0.5">
                          {formatBDT(inv.total_profit_earned)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-3 border-t border-slate-200">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingInvTx(null);
                          setInvActionMsg('');
                          setDetailInvestor(inv);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0B5D38] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        প্রোফাইল ও হিস্ট্রি
                      </button>
                      {['superadmin', 'admin'].includes(authUser.role) && (
                        <>
                          <button
                            type="button"
                            disabled={submittingAction}
                            onClick={async () => {
                              setSubmittingAction(true);
                              try {
                                await submitInvestorTransaction(inv, 'savings', 2000, 'মাসিক সঞ্চয় জমা');
                              } finally {
                                setSubmittingAction(false);
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg whitespace-nowrap shrink-0 disabled:opacity-60"
                            title="এক ক্লিকে ২,০০০ টাকা মাসিক সঞ্চয় জমা করুন"
                          >
                            + ৳২,০০০ সঞ্চয়
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setModalError('');
                              setInvTxForm({ txType: 'savings', amount: '2000', note: 'মাসিক সঞ্চয় জমা' });
                              setInvTxTarget(inv);
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-[#0B5D38] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg whitespace-nowrap shrink-0"
                          >
                            + সঞ্চয় / মূলধন
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditInvestor(inv)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            এডিট ও ছবি
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetInvestorCreds(inv)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            {inv.hasPassword ? 'পাসওয়ার্ড' : 'পাসওয়ার্ড সেট'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 4.5: OTHER INCOME / EXPENSE & FOUNDER SAVINGS LEDGER (Visible to Admin, Staff, Viewer, Superadmin) */}
          {activeTab === 'ledger' && otherLedger && overview && (
            <div className="space-y-6">
              {ledgerActionMsg && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-[#0B5D38] flex items-center justify-between">
                  <span>{ledgerActionMsg}</span>
                  <button type="button" onClick={() => setLedgerActionMsg('')} className="text-emerald-700">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Loan Charge Rules & Forecast */}
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                  <h3 className="text-sm font-bold text-slate-900">লোন চার্জ নীতিমালা ও বিলম্ব ফি</h3>
                  <div className="divide-y divide-slate-100 text-xs">
                    {otherLedger.loanChargeRules.map((rule, idx) => (
                      <div key={idx} className="py-2 flex items-center justify-between">
                        <span className="text-slate-700">{rule.range}</span>
                        <span className="font-mono tabular-nums font-semibold text-[#0B5D38]">{formatBDT(rule.fee)}</span>
                      </div>
                    ))}
                    <div className="py-2 flex items-center justify-between text-amber-800">
                      <span>বিলম্ব ফি (প্রতি ৳১,০০০ বকেয়া কিস্তিতে)</span>
                      <span className="font-mono tabular-nums font-bold">৳৯০</span>
                    </div>
                  </div>
                  <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs">
                    <div className="font-bold text-slate-900">আগামী মাসের লোন প্রাক্কলন</div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">আগামী মাসে সম্ভাব্য আদায়</span>
                      <span className="font-mono tabular-nums font-semibold">{formatBDT(overview.summary.nextMonthExpectedCollection || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">আনুমানিক আদায় ঝুঁকি (২০%)</span>
                      <span className="font-mono tabular-nums text-red-700">- {formatBDT(overview.summary.nextMonthEstimatedRisk || 0)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">পূর্বের মাসের অবশিষ্ট ব্যালেন্স</span>
                      <span className="font-mono tabular-nums text-slate-800">+ {formatBDT(overview.summary.currentBalance || 0)}</span>
                    </div>
                    <div className="flex justify-between pt-1 border-t border-slate-200 font-bold text-[#0B5D38]">
                      <span>প্রদানযোগ্য লোনের পরিমাণ</span>
                      <span className="font-mono tabular-nums">{formatBDT(overview.summary.nextMonthLoanableAmount || 0)}</span>
                    </div>
                  </div>
                </div>

                {/* Founder Monthly Savings Matrix */}
                <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        উদ্যোক্তাদের মাসিক সঞ্চয় হিসাব ({toBanglaDigits(otherLedger.founderMonthlySavings.length)} মাস)
                      </h3>
                      <div className="font-mono tabular-nums text-xs font-bold text-[#0B5D38]">
                        মোট সঞ্চয়: {formatBDT(overview.summary.totalSavings || 211000)}
                      </div>
                    </div>
                    {isAdminAccess && (
                      <button
                        type="button"
                        onClick={() =>
                          setFounderSavingModal({
                            month: '',
                            faysal: '2000',
                            noman: '2000',
                            tajul: '2000',
                            ikbal: '2000',
                            mikail: '2000',
                          })
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        নতুন মাসের সঞ্চয় জমা
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-xs text-right">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                        <tr>
                          <th className="px-3 py-2 text-left">মাস</th>
                          <th className="px-3 py-2">ফয়সাল</th>
                          <th className="px-3 py-2">নোমান</th>
                          <th className="px-3 py-2">তাজুল</th>
                          <th className="px-3 py-2">ইকবাল</th>
                          <th className="px-3 py-2">মিকাইল</th>
                          {isAdminAccess && <th className="px-3 py-2 text-center">সংশোধন</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {otherLedger.founderMonthlySavings.map((row) => (
                          <tr key={row.id || row.month} className="hover:bg-slate-50">
                            <td className="px-3 py-1.5 text-left font-sans text-slate-700">{row.month}</td>
                            <td className="px-3 py-1.5">{formatBDT(row.faysal)}</td>
                            <td className="px-3 py-1.5">{formatBDT(row.noman)}</td>
                            <td className="px-3 py-1.5">{formatBDT(row.tajul)}</td>
                            <td className="px-3 py-1.5">{formatBDT(row.ikbal)}</td>
                            <td className="px-3 py-1.5">{formatBDT(row.mikail)}</td>
                            {isAdminAccess && (
                              <td className="px-3 py-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFounderSavingModal({
                                      id: row.id,
                                      month: row.month,
                                      faysal: String(row.faysal),
                                      noman: String(row.noman),
                                      tajul: String(row.tajul),
                                      ikbal: String(row.ikbal),
                                      mikail: String(row.mikail),
                                    })
                                  }
                                  className="p-1 text-slate-500 hover:text-[#0B5D38]"
                                  title="এই মাসের সঞ্চয় সংশোধন করুন"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Add New Other Income / Expense (Admin & Superadmin) */}
              {['superadmin', 'admin'].includes(authUser.role) && (
                <form onSubmit={handleAddOtherLedger} className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-end gap-3 text-xs">
                  <div>
                    <label className="block text-slate-600 mb-1">ধরন</label>
                    <select
                      value={newOtherEntry.entryType}
                      onChange={(e) => setNewOtherEntry({ ...newOtherEntry, entryType: e.target.value as 'income' | 'expense' })}
                      className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="income">অন্যান্য আয় (+)</option>
                      <option value="expense">অন্যান্য ব্যয় (-)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">মাস</label>
                    <input
                      type="text"
                      value={newOtherEntry.entryMonth}
                      onChange={(e) => setNewOtherEntry({ ...newOtherEntry, entryMonth: e.target.value })}
                      className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg w-32"
                    />
                  </div>
                  <div className="flex-1 min-w-[200px]">
                    <label className="block text-slate-600 mb-1">বিবরণ *</label>
                    <input
                      type="text"
                      required
                      value={newOtherEntry.description}
                      onChange={(e) => setNewOtherEntry({ ...newOtherEntry, description: e.target.value })}
                      placeholder="যেমন: লোন ফর্ম/বই বাবদ বা স্টেশনারি"
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">টাকা (৳) *</label>
                    <input
                      type="number"
                      required
                      min={1}
                      value={newOtherEntry.amount}
                      onChange={(e) => setNewOtherEntry({ ...newOtherEntry, amount: e.target.value })}
                      className="px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono w-28"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg"
                  >
                    এন্ট্রি যোগ করুন
                  </button>
                </form>
              )}

              {/* Other Income vs Expense Searchable Ledger with Mistake Correction */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-lg text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerView('income');
                        setEditingLedgerRow(null);
                      }}
                      className={`px-3 py-1.5 rounded-md font-semibold ${
                        ledgerView === 'income' ? 'bg-white text-[#0B5D38] shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      অন্যান্য আয় ({toBanglaDigits(otherLedger.income.length)}টি · {formatBDT(overview.summary.otherIncomeTotal || 0)})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLedgerView('expense');
                        setEditingLedgerRow(null);
                      }}
                      className={`px-3 py-1.5 rounded-md font-semibold ${
                        ledgerView === 'expense' ? 'bg-white text-red-700 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      অন্যান্য ব্যয় ({toBanglaDigits(otherLedger.expense.length)}টি · {formatBDT(overview.summary.otherExpenseTotal || 0)})
                    </button>
                  </div>

                  <input
                    type="text"
                    value={ledgerSearch}
                    onChange={(e) => setLedgerSearch(e.target.value)}
                    placeholder="মাস বা বিবরণ দিয়ে খুঁজুন..."
                    className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg min-w-[220px]"
                  />
                </div>
                <div className="overflow-x-auto max-h-96">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                      <tr>
                        <th className="px-4 py-2.5">ক্রমিক</th>
                        <th className="px-4 py-2.5">মাস</th>
                        <th className="px-4 py-2.5">বিবরণ</th>
                        <th className="px-4 py-2.5 text-right">পরিমাণ</th>
                        {isAdminAccess && <th className="px-4 py-2.5 text-right">সংশোধন</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(ledgerView === 'income' ? otherLedger.income : otherLedger.expense)
                        .filter(
                          (item) =>
                            !ledgerSearch.trim() ||
                            item.description.toLowerCase().includes(ledgerSearch.toLowerCase()) ||
                            item.entry_month.toLowerCase().includes(ledgerSearch.toLowerCase())
                        )
                        .map((item) => {
                          const isEditing = editingLedgerRow?.id === item.id;
                          return (
                            <tr key={item.id} className="hover:bg-slate-50">
                              <td className="px-4 py-2 font-mono text-slate-500">#{toBanglaDigits(item.serial_no)}</td>
                              <td className="px-4 py-2 text-slate-600">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editingLedgerRow.entryMonth}
                                    onChange={(e) =>
                                      setEditingLedgerRow({ ...editingLedgerRow, entryMonth: e.target.value })
                                    }
                                    className="w-28 px-2 py-1 bg-white border border-slate-300 rounded text-xs"
                                  />
                                ) : (
                                  item.entry_month
                                )}
                              </td>
                              <td className="px-4 py-2 font-medium text-slate-900">
                                {isEditing ? (
                                  <input
                                    type="text"
                                    value={editingLedgerRow.description}
                                    onChange={(e) =>
                                      setEditingLedgerRow({ ...editingLedgerRow, description: e.target.value })
                                    }
                                    className="w-full min-w-[160px] px-2 py-1 bg-white border border-slate-300 rounded text-xs"
                                  />
                                ) : (
                                  item.description
                                )}
                              </td>
                              <td
                                className={`px-4 py-2 text-right font-mono tabular-nums font-semibold ${
                                  ledgerView === 'income' ? 'text-[#0B5D38]' : 'text-red-700'
                                }`}
                              >
                                {isEditing ? (
                                  <input
                                    type="number"
                                    min={1}
                                    value={editingLedgerRow.amount}
                                    onChange={(e) =>
                                      setEditingLedgerRow({ ...editingLedgerRow, amount: e.target.value })
                                    }
                                    className="w-24 px-2 py-1 bg-white border border-slate-300 rounded text-xs text-right font-mono"
                                  />
                                ) : (
                                  formatBDT(item.amount)
                                )}
                              </td>
                              {isAdminAccess && (
                                <td className="px-4 py-2 text-right whitespace-nowrap">
                                  {isEditing ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={handleSaveLedgerEdit}
                                        className="px-2 py-1 bg-[#0B5D38] text-white rounded text-[11px] font-semibold"
                                      >
                                        সংরক্ষণ
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingLedgerRow(null)}
                                        className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px]"
                                      >
                                        বাতিল
                                      </button>
                                    </div>
                                  ) : confirmDeleteLedgerId === item.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteLedgerEntry(item.id)}
                                        className="px-2 py-1 bg-red-600 text-white rounded text-[11px] font-semibold"
                                      >
                                        নিশ্চিত?
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteLedgerId(null)}
                                        className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px]"
                                      >
                                        না
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditingLedgerRow({
                                            id: item.id,
                                            entryMonth: item.entry_month,
                                            description: item.description,
                                            amount: String(item.amount),
                                          })
                                        }
                                        className="p-1 text-slate-500 hover:text-[#0B5D38]"
                                        title="সংশোধন করুন"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteLedgerId(item.id)}
                                        className="p-1 text-slate-400 hover:text-red-600"
                                        title="ভুল এন্ট্রি মুছুন"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: BIJOY BANGLA & PDF LEDGER IMPORTER */}
          {activeTab === 'import' && (
            <div className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">বিজয় বাংলা ও পিডিএফ (PDF / CSV) হিসাব ইম্পোর্ট</h2>
                  <p className="text-xs text-slate-600 mt-1">
                    আপনার বিগত বছরের বিজয় বাংলা (SutonnyMJ) ফন্টে সাজানো পিডিএফ বা এক্সেল/সিএসভি ফাইল আপলোড করুন অথবা টেক্সট পেস্ট করুন। সিস্টেম স্বয়ংক্রিয়ভাবে বিজয় বাংলা থেকে ইউনিকোডে রূপান্তর করে সদস্য আইডি ও কিস্তির হিসাব তৈরি করবে।
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg cursor-pointer">
                    <Upload className="w-4 h-4" />
                    {importingPdf ? 'পিডিএফ পড়া হচ্ছে...' : 'PDF / CSV ফাইল আপলোড করুন'}
                    <input
                      type="file"
                      accept=".pdf,.csv,.txt"
                      className="hidden"
                      onChange={(e) => handlePdfUpload(e.target.files?.[0])}
                    />
                  </label>

                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={forceBijoy}
                      onChange={(e) => setForceBijoy(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    বিজয় বাংলা (SutonnyMJ) → ইউনিকোড কনভার্টার সক্রিয় রাখুন
                  </label>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    অথবা সরাসরি পিডিএফ/এক্সেল থেকে কপি করা টেক্সট পেস্ট করুন (প্রতি লাইনে: সদস্য নং | নাম | মোবাইল | আসল টাকা | মোট প্রদেয় | আদায়)
                  </label>
                  <textarea
                    rows={5}
                    value={importRawText}
                    onChange={(e) => setImportRawText(e.target.value)}
                    placeholder="উদাহরণ: SRJ-1010 | মোছাঃ ফাতেমা খাতুন | 01712345670 | 40000 | 44800 | 22400 | 40 | 20"
                    className="w-full p-3 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                  <div className="mt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleParseTextNow}
                      className="px-4 py-2 text-xs font-semibold text-slate-800 bg-slate-200 hover:bg-slate-300 rounded-lg"
                    >
                      রূপান্তর ও প্রিভিউ দেখুন
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportRawText(convertBijoyToUnicode(importRawText))}
                      className="px-3 py-2 text-xs font-medium text-[#0B5D38] bg-emerald-50 hover:bg-emerald-100 rounded-lg"
                    >
                      শুধু টেক্সট ইউনিকোড করুন
                    </button>
                    {importStatusMsg && <span className="text-xs font-medium text-[#0B5D38]">{importStatusMsg}</span>}
                  </div>
                </div>
              </div>

              {parsedRows.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      প্রিভিউ ({toBanglaDigits(parsedRows.length)}টি হিসাব)
                    </h3>
                    <button
                      type="button"
                      onClick={handleCommitImport}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg"
                    >
                      ডাটাবেজে চূড়ান্ত ইম্পোর্ট করুন
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5">সদস্য নং</th>
                          <th className="px-4 py-2.5">নাম</th>
                          <th className="px-4 py-2.5">মোবাইল</th>
                          <th className="px-4 py-2.5 text-right">ঋণ আসল</th>
                          <th className="px-4 py-2.5 text-right">মোট প্রদেয়</th>
                          <th className="px-4 py-2.5 text-right">আদায়</th>
                          <th className="px-4 py-2.5 text-right">কিস্তি</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {parsedRows.map((row, idx) => (
                          <tr key={idx}>
                            <td className="px-4 py-2 font-mono">{row.memberNo}</td>
                            <td className="px-4 py-2 font-semibold">{row.name}</td>
                            <td className="px-4 py-2 font-mono">{row.phone}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums">{formatBDT(row.principalAmount)}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums">{formatBDT(row.totalPayable)}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums text-[#0B5D38]">{formatBDT(row.paidAmount)}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums">
                              {toBanglaDigits(row.paidInstallments)}/{toBanglaDigits(row.totalInstallments)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 6: REPORTS & A4 PRINT CENTER */}
          {activeTab === 'reports' && overview && (
            <div className="space-y-4">
              <div className="no-print flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">বিস্তারিত আর্থিক রিপোর্ট ও প্রিন্ট সেন্টার</h2>
                  <p className="text-xs text-slate-500">
                    পুরোনো হিসাবের ১৬১টি ঋণ, ৫ উদ্যোক্তার মূলধন, ২২ মাসের সঞ্চয় ও অন্যান্য আয়-ব্যয়ের পূর্ণাঙ্গ বিবরণী
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportCsvReport}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    Excel/CSV ডাউনলোড
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg whitespace-nowrap"
                  >
                    <Printer className="w-4 h-4" />
                    A4 রিপোর্ট প্রিন্ট করুন
                  </button>
                </div>
              </div>

              {/* Report Filter Switcher & Controls */}
              <div className="no-print bg-white border border-slate-200 rounded-xl p-3 space-y-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `সমন্বিত পূর্ণ রিপোর্ট (${toBanglaDigits(members.length)} জন)` },
                      { id: 'active', label: `চলমান ঋণ (${toBanglaDigits(overview.summary.activeLoans)})` },
                      { id: 'due', label: `বকেয়া / ডিউ ওয়াচলিস্ট` },
                      { id: 'closed', label: `পরিশোধিত / PAID (${toBanglaDigits(overview.summary.closedLoans)})` },
                      { id: 'founders', label: 'উদ্যোক্তা ও ২২ মাসের সঞ্চয়' },
                      { id: 'ledger', label: 'অন্যান্য আয় ও ব্যয়' },
                      { id: 'collectors', label: 'মাঠ আদায় সারসংক্ষেপ' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setReportFilter(tab.id)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                        reportFilter === tab.id
                          ? 'bg-[#0B5D38] text-white'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
                  <div className="relative flex-1 min-w-[220px] max-w-sm">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={reportSearch}
                      onChange={(e) => setReportSearch(e.target.value)}
                      placeholder="রিপোর্টে নাম, সদস্য নং, ঋণ কোড বা এলাকা খুঁজুন..."
                      className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-slate-700">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={reportShowSeals}
                        onChange={(e) => setReportShowSeals(e.target.checked)}
                        className="rounded border-slate-300 text-[#0B5D38]"
                      />
                      <span>PAID / DUE সীল দেখান</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={reportAutoSeal}
                        onChange={(e) => setReportAutoSeal(e.target.checked)}
                        className="rounded border-slate-300 text-[#0B5D38]"
                      />
                      <span>সূর্যোদয় অটো সীল</span>
                    </label>
                  </div>
                </div>
              </div>

              <div id="print-surface" className="print-a4 bg-white border border-slate-200 rounded-xl p-8 space-y-6">
                <div className="flex items-start justify-between border-b-2 border-[#0B5D38] pb-4">
                  <div>
                    <img
                      src="/assets/aistudio/logo-horizontal-color_0a22b5ab.svg"
                      alt="সূর্যোদয়"
                      className="h-12 object-contain mb-1.5"
                    />
                    <div className="text-xs text-slate-600">নতুন দিনের স্বপ্ন, আপনার পাশে আমরা · বন্দর, নারায়ণগঞ্জ-১৪০০</div>
                  </div>
                  <div className="text-right text-xs text-slate-600">
                    <div className="text-sm font-bold text-slate-900">সমন্বিত আর্থিক বিবরণী ও রিকভারি প্রতিবেদন</div>
                    <div>তারিখ: {formatBanglaDate(new Date().toISOString())}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                  <div>
                    <div className="text-slate-500">মোট ঋণ ({toBanglaDigits(overview.summary.closedLoans)} পরিশোধিত / {toBanglaDigits(overview.summary.activeLoans)} চলমান)</div>
                    <div className="font-mono text-base font-bold">{toBanglaDigits(overview.summary.totalLoans || members.length)}টি</div>
                  </div>
                  <div>
                    <div className="text-slate-500">মোট বিতরণ (+২০% মুনাফা)</div>
                    <div className="font-mono text-base font-bold">
                      {formatBDT(overview.summary.totalDisbursed)} ({formatBDT(overview.summary.totalPayable)})
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">মোট কিস্তি আদায়</div>
                    <div className="font-mono text-base font-bold text-[#0B5D38]">
                      {formatBDT(overview.summary.totalCollected)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">মোট বকেয়া স্থিতি</div>
                    <div className="font-mono text-base font-bold text-orange-700">
                      {formatBDT(overview.summary.totalDue)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">প্রাথমিক মূলধন + সঞ্চয়</div>
                    <div className="font-mono text-sm font-bold text-slate-900">
                      {formatBDT(overview.summary.initialCapital || 0)} + {formatBDT(overview.summary.totalSavings || 0)} = {formatBDT(overview.summary.totalInvestorCapital)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">অন্যান্য আয় / ব্যয়</div>
                    <div className="font-mono text-sm font-bold text-slate-900">
                      {formatBDT(overview.summary.otherIncomeTotal || 0)} / {formatBDT(overview.summary.otherExpenseTotal || 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">বর্তমান ব্যালেন্স</div>
                    <div className="font-mono text-sm font-bold text-slate-900">
                      {formatBDT(overview.summary.currentBalance || 0)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">আগামী মাসে প্রদানযোগ্য লোন</div>
                    <div className="font-mono text-sm font-bold text-[#0B5D38]">
                      {formatBDT(overview.summary.nextMonthLoanableAmount || 0)}
                    </div>
                  </div>
                </div>

                {(reportFilter === 'all' || reportFilter === 'founders') && (
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2">উদ্যোক্তা ও বিনিয়োগকারী মূলধন বণ্টন</h3>
                    <table className="w-full text-xs border-collapse border border-slate-200 mb-4">
                      <thead className="bg-slate-100">
                        <tr>
                          <th className="border border-slate-200 px-3 py-2 text-left">নাম</th>
                          <th className="border border-slate-200 px-3 py-2 text-left">পিতা ও NID</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">প্রাথমিক মূলধন</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">মাসিক সঞ্চয়</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">মোট পুঁজি</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">শেয়ার (%)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {investors.map((inv) => (
                          <tr key={inv.id}>
                            <td className="border border-slate-200 px-3 py-1.5 font-semibold">{inv.full_name}</td>
                            <td className="border border-slate-200 px-3 py-1.5 text-slate-600">
                              {inv.father_name || '—'} · {inv.nid ? toBanglaDigits(inv.nid) : '—'}
                            </td>
                            <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums">
                              {formatBDT(inv.initial_capital || inv.invested_amount)}
                            </td>
                            <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums">
                              {formatBDT(inv.monthly_savings || 0)}
                            </td>
                            <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums font-bold">
                              {formatBDT(inv.invested_amount)}
                            </td>
                            <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums">
                              {toBanglaDigits(inv.share_percent)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>

                    {reportFilter === 'founders' && otherLedger && (
                      <div className="mt-4">
                        <h3 className="text-sm font-bold text-slate-900 mb-2">উদ্যোক্তাদের মাসিক সঞ্চয় বিবরণী (ফেব্রু ২০২৫ – নভে ২০২৬)</h3>
                        <table className="w-full text-xs border-collapse border border-slate-200">
                          <thead className="bg-slate-100">
                            <tr>
                              <th className="border border-slate-200 px-3 py-2 text-left">মাস</th>
                              <th className="border border-slate-200 px-3 py-2 text-right">ফয়সাল</th>
                              <th className="border border-slate-200 px-3 py-2 text-right">নোমান</th>
                              <th className="border border-slate-200 px-3 py-2 text-right">তাজুল</th>
                              <th className="border border-slate-200 px-3 py-2 text-right">ইকবাল</th>
                              <th className="border border-slate-200 px-3 py-2 text-right">মিকাইল</th>
                            </tr>
                          </thead>
                          <tbody className="font-mono tabular-nums">
                            {otherLedger.founderMonthlySavings.map((row) => (
                              <tr key={row.month}>
                                <td className="border border-slate-200 px-3 py-1.5 font-sans">{row.month}</td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(row.faysal)}</td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(row.noman)}</td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(row.tajul)}</td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(row.ikbal)}</td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right">{formatBDT(row.mikail)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {reportFilter === 'ledger' && otherLedger && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div>
                      <h3 className="text-sm font-bold text-[#0B5D38] mb-2">
                        অন্যান্য আয় ({toBanglaDigits(otherLedger.income.length)}টি · {formatBDT(overview.summary.otherIncomeTotal || 0)})
                      </h3>
                      <table className="w-full text-xs border-collapse border border-slate-200">
                        <thead className="bg-slate-100">
                          <tr>
                            <th className="border border-slate-200 px-2.5 py-1.5 text-left">মাস</th>
                            <th className="border border-slate-200 px-2.5 py-1.5 text-left">বিবরণ</th>
                            <th className="border border-slate-200 px-2.5 py-1.5 text-right">টাকা</th>
                          </tr>
                        </thead>
                        <tbody>
                          {otherLedger.income.map((i) => (
                            <tr key={i.id}>
                              <td className="border border-slate-200 px-2.5 py-1 text-slate-600">{i.entry_month}</td>
                              <td className="border border-slate-200 px-2.5 py-1">{i.description}</td>
                              <td className="border border-slate-200 px-2.5 py-1 text-right font-mono tabular-nums text-[#0B5D38]">
                                {formatBDT(i.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-red-700 mb-2">
                        অন্যান্য ব্যয় ({toBanglaDigits(otherLedger.expense.length)}টি · {formatBDT(overview.summary.otherExpenseTotal || 0)})
                      </h3>
                      <table className="w-full text-xs border-collapse border border-slate-200">
                        <thead className="bg-slate-100">
                          <tr>
                            <th className="border border-slate-200 px-2.5 py-1.5 text-left">মাস</th>
                            <th className="border border-slate-200 px-2.5 py-1.5 text-left">বিবরণ</th>
                            <th className="border border-slate-200 px-2.5 py-1.5 text-right">টাকা</th>
                          </tr>
                        </thead>
                        <tbody>
                          {otherLedger.expense.map((e) => (
                            <tr key={e.id}>
                              <td className="border border-slate-200 px-2.5 py-1 text-slate-600">{e.entry_month}</td>
                              <td className="border border-slate-200 px-2.5 py-1">{e.description}</td>
                              <td className="border border-slate-200 px-2.5 py-1 text-right font-mono tabular-nums text-red-700">
                                {formatBDT(e.amount)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {reportFilter === 'collectors' && (
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2">মাঠ আদায় ও কর্মী ভিত্তিক আদায় বিবরণী</h3>
                    <table className="w-full text-xs border-collapse border border-slate-200">
                      <thead className="bg-slate-100">
                        <tr>
                          <th className="border border-slate-200 px-3 py-2 text-left">কর্মকর্তা / আদায়কারী</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">কিস্তি রসিদ সংখ্যা</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">মোট আদায়</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(overview.collectorStats || []).map((col) => (
                          <tr key={col.collector}>
                            <td className="border border-slate-200 px-3 py-2 font-semibold">{col.collector}</td>
                            <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums">
                              {toBanglaDigits(col.installmentCount)}টি
                            </td>
                            <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums font-bold text-[#0B5D38]">
                              {formatBDT(col.totalCollected)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {(reportFilter === 'all' || reportFilter === 'active' || reportFilter === 'due' || reportFilter === 'closed') && (
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-2">
                      {reportFilter === 'active'
                        ? 'চলমান ঋণের তালিকা'
                        : reportFilter === 'due'
                        ? 'বকেয়া / ডিউ পাওনাদার ওয়াচলিস্ট (বড় অঙ্ক থেকে ক্রমান্বয়ে)'
                        : reportFilter === 'closed'
                        ? 'সম্পূর্ণ পরিশোধিত (PAID) ঋণের তালিকা'
                        : `গ্রাহক ভিত্তিক ঋণ ও কিস্তি তালিকা (${toBanglaDigits(members.length)} জন)`}
                    </h3>
                    <table className="w-full text-xs border-collapse border border-slate-200">
                      <thead className="bg-slate-100">
                        <tr>
                          <th className="border border-slate-200 px-3 py-2 text-left">ঋণ ও সদস্য</th>
                          <th className="border border-slate-200 px-3 py-2 text-left">নাম ও মোবাইল</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">কিস্তি</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">মোট প্রদেয়</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">আদায়</th>
                          <th className="border border-slate-200 px-3 py-2 text-right">বকেয়া</th>
                          {reportShowSeals && <th className="border border-slate-200 px-3 py-2 text-center">সীল / অবস্থা</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {members
                          .filter((m) => {
                            const l = m.loans?.[0];
                            const st = l?.status || m.status;
                            const dueAmt = l ? Math.max(0, l.total_payable - l.paid_amount) : 0;
                            const matchesTab =
                              reportFilter === 'active'
                                ? st !== 'closed' && m.status !== 'completed'
                                : reportFilter === 'due'
                                ? dueAmt > 0
                                : reportFilter === 'closed'
                                ? st === 'closed' || m.status === 'completed' || dueAmt === 0
                                : true;
                            if (!matchesTab) return false;
                            const q = reportSearch.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              m.name.toLowerCase().includes(q) ||
                              m.member_no.toLowerCase().includes(q) ||
                              m.phone.includes(reportSearch.trim()) ||
                              (m.address || '').toLowerCase().includes(q) ||
                              (l?.loan_code || '').toLowerCase().includes(q)
                            );
                          })
                          .sort((a, b) => {
                            if (reportFilter !== 'due') return 0;
                            const dueA = a.loans?.[0] ? Math.max(0, a.loans[0].total_payable - a.loans[0].paid_amount) : 0;
                            const dueB = b.loans?.[0] ? Math.max(0, b.loans[0].total_payable - b.loans[0].paid_amount) : 0;
                            return dueB - dueA;
                          })
                          .map((m) => {
                            const l = m.loans?.[0];
                            const due = l ? Math.max(0, l.total_payable - l.paid_amount) : 0;
                            const sealStatus: 'paid' | 'due' | 'partial' =
                              l?.status === 'closed' || due <= 0 ? 'paid' : (l?.paid_amount || 0) > 0 ? 'partial' : 'due';
                            return (
                              <tr key={m.id}>
                                <td className="border border-slate-200 px-3 py-1.5 font-mono">
                                  {l?.loan_code || m.member_no} <span className="text-slate-400">({m.member_no})</span>
                                </td>
                                <td className="border border-slate-200 px-3 py-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openMemberProfile(m)}
                                    className="font-semibold text-slate-900 hover:text-[#0B5D38] hover:underline text-left"
                                  >
                                    {m.name}
                                  </button>{' '}
                                  <span className="text-slate-500">({toBanglaDigits(m.phone)})</span>
                                </td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums">
                                  {l ? `${toBanglaDigits(l.paid_installments)}/${toBanglaDigits(l.total_installments)}` : '—'}
                                </td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums">
                                  {l ? formatBDT(l.total_payable) : '—'}
                                </td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums text-[#0B5D38]">
                                  {l ? formatBDT(l.paid_amount) : '—'}
                                </td>
                                <td className="border border-slate-200 px-3 py-1.5 text-right font-mono tabular-nums font-semibold">
                                  {l ? formatBDT(due) : '—'}
                                </td>
                                {reportShowSeals && (
                                  <td className="border border-slate-200 px-2 py-1 text-center">
                                    <PaidDueSeal status={sealStatus} dueAmount={due} compact />
                                  </td>
                                )}
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Official Footer & Surjodoy Auto Seal */}
                <div className="pt-6 mt-4 border-t border-slate-200 flex items-end justify-between gap-4">
                  <div className="space-y-4 text-xs text-slate-600">
                    <div>
                      <div className="font-semibold text-slate-800">সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প · বন্দর, নারায়ণগঞ্জ-১৪০০</div>
                      <div className="text-[11px] text-slate-500">
                        প্রস্তুতকারক: {authUser.fullName} · স্বয়ংক্রিয় ERP প্রতিবেদন
                      </div>
                    </div>
                    <div className="pt-4 w-44 border-t border-slate-300 text-center text-[11px] font-semibold text-slate-700">
                      প্রকল্প পরিচালক / হিসাবরক্ষক
                    </div>
                  </div>
                  {reportAutoSeal && (
                    <SurjodoyAutoSeal size="md" refCode={`RPT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`} />
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: TEAM AUDIT LOGS */}
          {activeTab === 'audit' && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">স্বচ্ছ কার্যবিবরণী লগ (Audit Trail)</h2>
                <p className="text-xs text-slate-500">
                  সিস্টেমে যেকোনো সদস্য যোগ, কিস্তি আদায় বা তথ্য পরিবর্তনের পূর্ণাঙ্গ রেকর্ড সকলের দেখার জন্য সংরক্ষিত।
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-3">সময়</th>
                      <th className="px-4 py-3">ব্যবহারকারী</th>
                      <th className="px-4 py-3">রোল</th>
                      <th className="px-4 py-3">কার্যক্রম</th>
                      <th className="px-4 py-3">বিস্তারিত বিবরণ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {formatBanglaDate(log.created_at)}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{log.actor_name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{log.actor_email}</div>
                        </td>
                        <td className="px-4 py-2.5 uppercase font-mono text-[11px]">{log.actor_role}</td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-[#0B5D38]">{log.action}</td>
                        <td className="px-4 py-2.5 text-slate-700">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 7B: SITE CONTENT CMS (ADMIN & SUPERADMIN) */}
          {activeTab === 'cms' && isAdminAccess && (
            <form onSubmit={handleSaveCms} className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    ওয়েবসাইট কন্টেন্ট ও ছবি ব্যবস্থাপনা (CMS)
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    মূল হোমপেইজের শিরোনাম, হিরো স্লাইডারের ছবি, আমাদের সম্পর্কে, কর্মসূচি, কর্মক্ষেত্র এবং যোগাযোগের তথ্য এখান থেকে পরিবর্তন করুন।
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setCmsContent(CLIENT_DEFAULT_SITE_CONTENT);
                      setCmsSaveMsg('ডিফল্ট কন্টেন্ট লোড হয়েছে। স্থায়ী করতে "সংরক্ষণ করুন" চাপুন।');
                    }}
                    className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
                  >
                    ডিফল্ট রিসেট
                  </button>
                  <button
                    type="submit"
                    disabled={cmsSaving}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {cmsSaving ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সংরক্ষণ করুন'}
                  </button>
                </div>
              </div>

              {cmsSaveMsg && (
                <div className="p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center justify-between">
                  <span>{cmsSaveMsg}</span>
                  <button type="button" onClick={() => setCmsSaveMsg('')} className="text-emerald-700 hover:text-emerald-900">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* 1. Identity & Breadcrumb */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">১. প্রতিষ্ঠান পরিচিতি ও স্লোগান</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">প্রতিষ্ঠানের নাম</label>
                    <input
                      type="text"
                      value={cmsContent.siteTitle}
                      onChange={(e) => setCmsContent({ ...cmsContent, siteTitle: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">মূল স্লোগান (Motto)</label>
                    <input
                      type="text"
                      value={cmsContent.motto}
                      onChange={(e) => setCmsContent({ ...cmsContent, motto: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">টপ ব্রেডক্রাম্ব স্ট্রিপ</label>
                    <input
                      type="text"
                      value={cmsContent.heroBreadcrumb}
                      onChange={(e) => setCmsContent({ ...cmsContent, heroBreadcrumb: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Hero Live Carousel Slides */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">২. হিরো লাইভ স্লাইডার (ছবি ও শিরোনাম)</h3>
                    <p className="text-xs text-slate-500 mt-0.5">প্রচ্ছদে এই স্লাইডগুলো স্বয়ংক্রিয়ভাবে ঘুরতে থাকবে।</p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setCmsContent({
                        ...cmsContent,
                        heroSlides: [
                          ...cmsContent.heroSlides,
                          {
                            id: `slide-${Date.now()}`,
                            title: 'নতুন কর্মসূচি শিরোনাম',
                            location: 'গ্রামীণ উন্নয়ন প্রকল্প',
                            subtitle: 'প্রত্যন্ত অঞ্চলের মানুষের জন্য সহজ শর্তে আর্থিক সহায়তা।',
                            imageUrl: '/src/assets/images/hero_river_sunrise_1795848878983.jpg',
                          },
                        ],
                      })
                    }
                    className="px-3 py-1.5 text-xs font-semibold text-[#0B5D38] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    স্লাইড যোগ করুন
                  </button>
                </div>

                <div className="space-y-4">
                  {cmsContent.heroSlides.map((slide, idx) => (
                    <div key={slide.id} className="p-4 border border-slate-200 rounded-lg bg-slate-50/70 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700">স্লাইড #{toBanglaDigits(idx + 1)}</span>
                        {cmsContent.heroSlides.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCmsContent({
                                ...cmsContent,
                                heroSlides: cmsContent.heroSlides.filter((_, i) => i !== idx),
                              })
                            }
                            className="text-xs text-red-600 hover:text-red-800 inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            মুছুন
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 lg:grid-cols-[200px_1fr] gap-4">
                        <div className="space-y-2">
                          <div className="aspect-video rounded-lg overflow-hidden border border-slate-300 bg-slate-200">
                            <img
                              src={slide.imageUrl}
                              alt={slide.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <label className="w-full py-1.5 px-2.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer">
                            <ImageIcon className="w-3.5 h-3.5" />
                            ছবি আপলোড
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                readImageFileToDataUrl(file, (dataUrl) => {
                                  const next = [...cmsContent.heroSlides];
                                  next[idx] = { ...slide, imageUrl: dataUrl };
                                  setCmsContent({ ...cmsContent, heroSlides: next });
                                });
                              }}
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">শিরোনাম</label>
                            <input
                              type="text"
                              value={slide.title}
                              onChange={(e) => {
                                const next = [...cmsContent.heroSlides];
                                next[idx] = { ...slide, title: e.target.value };
                                setCmsContent({ ...cmsContent, heroSlides: next });
                              }}
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">এলাকা / কিকার ট্যাগ</label>
                            <input
                              type="text"
                              value={slide.location}
                              onChange={(e) => {
                                const next = [...cmsContent.heroSlides];
                                next[idx] = { ...slide, location: e.target.value };
                                setCmsContent({ ...cmsContent, heroSlides: next });
                              }}
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">উপ-শিরোনাম / বিবরণ</label>
                            <textarea
                              rows={2}
                              value={slide.subtitle}
                              onChange={(e) => {
                                const next = [...cmsContent.heroSlides];
                                next[idx] = { ...slide, subtitle: e.target.value };
                                setCmsContent({ ...cmsContent, heroSlides: next });
                              }}
                              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-[11px] font-medium text-slate-600 mb-1">ছবির URL / পাথ</label>
                            <input
                              type="text"
                              value={slide.imageUrl}
                              onChange={(e) => {
                                const next = [...cmsContent.heroSlides];
                                next[idx] = { ...slide, imageUrl: e.target.value };
                                setCmsContent({ ...cmsContent, heroSlides: next });
                              }}
                              className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 3. About Us Section */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">৩. আমাদের সম্পর্কে ও লক্ষ্য (About Us)</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">সেকশন ট্যাগ</label>
                    <input
                      type="text"
                      value={cmsContent.about.kicker}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, about: { ...cmsContent.about, kicker: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">প্রতিষ্ঠাকাল</label>
                    <input
                      type="text"
                      value={cmsContent.about.established}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, about: { ...cmsContent.about, established: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">ছবির URL / আপলোড</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={cmsContent.about.imageUrl}
                        onChange={(e) =>
                          setCmsContent({ ...cmsContent, about: { ...cmsContent.about, imageUrl: e.target.value } })
                        }
                        className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                      <label className="px-2.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer shrink-0 inline-flex items-center">
                        <Upload className="w-3.5 h-3.5" />
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            readImageFileToDataUrl(file, (dataUrl) =>
                              setCmsContent({
                                ...cmsContent,
                                about: { ...cmsContent.about, imageUrl: dataUrl },
                              })
                            );
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">মূল শিরোনাম</label>
                    <input
                      type="text"
                      value={cmsContent.about.title}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, about: { ...cmsContent.about, title: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">বিস্তারিত পরিচিতি</label>
                    <textarea
                      rows={3}
                      value={cmsContent.about.description}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, about: { ...cmsContent.about, description: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">ভবিষ্যৎ লক্ষ্য (Vision)</label>
                    <textarea
                      rows={2}
                      value={cmsContent.about.vision}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, about: { ...cmsContent.about, vision: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="pt-2 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">মূল ভিত্তি / স্তম্ভসমূহ</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCmsContent({
                          ...cmsContent,
                          about: {
                            ...cmsContent.about,
                            pillars: [
                              ...cmsContent.about.pillars,
                              { title: 'নতুন অঙ্গীকার', description: 'অঙ্গীকারের সংক্ষিপ্ত বিবরণ লিখুন।' },
                            ],
                          },
                        })
                      }
                      className="text-xs font-semibold text-[#0B5D38] hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      স্তম্ভ যোগ করুন
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {cmsContent.about.pillars.map((pillar, idx) => (
                      <div key={idx} className="p-3 border border-slate-200 rounded-lg bg-slate-50 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-500">স্তম্ভ #{toBanglaDigits(idx + 1)}</span>
                          {cmsContent.about.pillars.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setCmsContent({
                                  ...cmsContent,
                                  about: {
                                    ...cmsContent.about,
                                    pillars: cmsContent.about.pillars.filter((_, i) => i !== idx),
                                  },
                                })
                              }
                              className="text-[11px] text-red-600 hover:underline"
                            >
                              মুছুন
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={pillar.title}
                          onChange={(e) => {
                            const next = [...cmsContent.about.pillars];
                            next[idx] = { ...pillar, title: e.target.value };
                            setCmsContent({ ...cmsContent, about: { ...cmsContent.about, pillars: next } });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-md"
                        />
                        <textarea
                          rows={2}
                          value={pillar.description}
                          onChange={(e) => {
                            const next = [...cmsContent.about.pillars];
                            next[idx] = { ...pillar, description: e.target.value };
                            setCmsContent({ ...cmsContent, about: { ...cmsContent.about, pillars: next } });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4. What We Do Programs */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">৪. আমরা যা করি (কর্মসূচি সমূহ)</h3>
                  <button
                    type="button"
                    onClick={() =>
                      setCmsContent({
                        ...cmsContent,
                        whatWeDo: {
                          ...cmsContent.whatWeDo,
                          programs: [
                            ...cmsContent.whatWeDo.programs,
                            {
                              code: `0${cmsContent.whatWeDo.programs.length + 1}`,
                              title: 'নতুন কর্মসূচি',
                              highlight: 'বিশেষ সুবিধা',
                              summary: 'কর্মসূচির সংক্ষিপ্ত বিবরণ লিখুন।',
                              imageUrl: '/src/assets/images/hero_village_market_farmer_1795848880157.jpg',
                            },
                          ],
                        },
                      })
                    }
                    className="px-3 py-1.5 text-xs font-semibold text-[#0B5D38] bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    কর্মসূচি যোগ করুন
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">কিকার</label>
                    <input
                      type="text"
                      value={cmsContent.whatWeDo.kicker}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          whatWeDo: { ...cmsContent.whatWeDo, kicker: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">সেকশন শিরোনাম</label>
                    <input
                      type="text"
                      value={cmsContent.whatWeDo.title}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          whatWeDo: { ...cmsContent.whatWeDo, title: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">উপ-শিরোনাম</label>
                    <input
                      type="text"
                      value={cmsContent.whatWeDo.subtitle}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          whatWeDo: { ...cmsContent.whatWeDo, subtitle: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {cmsContent.whatWeDo.programs.map((prog, idx) => (
                    <div key={idx} className="p-4 border border-slate-200 rounded-lg bg-slate-50 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700">কর্মসূচি #{prog.code}</span>
                        {cmsContent.whatWeDo.programs.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCmsContent({
                                ...cmsContent,
                                whatWeDo: {
                                  ...cmsContent.whatWeDo,
                                  programs: cmsContent.whatWeDo.programs.filter((_, i) => i !== idx),
                                },
                              })
                            }
                            className="text-xs text-red-600 hover:underline inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            মুছুন
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">কোড</label>
                          <input
                            type="text"
                            value={prog.code}
                            onChange={(e) => {
                              const next = [...cmsContent.whatWeDo.programs];
                              next[idx] = { ...prog, code: e.target.value };
                              setCmsContent({ ...cmsContent, whatWeDo: { ...cmsContent.whatWeDo, programs: next } });
                            }}
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="block text-[11px] font-medium text-slate-600 mb-1">কর্মসূচির নাম</label>
                          <input
                            type="text"
                            value={prog.title}
                            onChange={(e) => {
                              const next = [...cmsContent.whatWeDo.programs];
                              next[idx] = { ...prog, title: e.target.value };
                              setCmsContent({ ...cmsContent, whatWeDo: { ...cmsContent.whatWeDo, programs: next } });
                            }}
                            className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">হাইলাইট / মূল সুবিধা</label>
                        <input
                          type="text"
                          value={prog.highlight}
                          onChange={(e) => {
                            const next = [...cmsContent.whatWeDo.programs];
                            next[idx] = { ...prog, highlight: e.target.value };
                            setCmsContent({ ...cmsContent, whatWeDo: { ...cmsContent.whatWeDo, programs: next } });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">বিবরণ</label>
                        <textarea
                          rows={2}
                          value={prog.summary}
                          onChange={(e) => {
                            const next = [...cmsContent.whatWeDo.programs];
                            next[idx] = { ...prog, summary: e.target.value };
                            setCmsContent({ ...cmsContent, whatWeDo: { ...cmsContent.whatWeDo, programs: next } });
                          }}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-600 mb-1">ছবির URL / আপলোড</label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={prog.imageUrl}
                            onChange={(e) => {
                              const next = [...cmsContent.whatWeDo.programs];
                              next[idx] = { ...prog, imageUrl: e.target.value };
                              setCmsContent({ ...cmsContent, whatWeDo: { ...cmsContent.whatWeDo, programs: next } });
                            }}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 rounded-md"
                          />
                          <label className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer inline-flex items-center">
                            <Upload className="w-3.5 h-3.5" />
                            <input
                              type="file"
                              accept="image/*"
                              className="hidden"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                readImageFileToDataUrl(file, (dataUrl) => {
                                  const next = [...cmsContent.whatWeDo.programs];
                                  next[idx] = { ...prog, imageUrl: dataUrl };
                                  setCmsContent({ ...cmsContent, whatWeDo: { ...cmsContent.whatWeDo, programs: next } });
                                });
                              }}
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 5. Where We Work */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">৫. আমাদের কর্মক্ষেত্র (Where We Work)</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">কিকার</label>
                    <input
                      type="text"
                      value={cmsContent.whereWeWork.kicker}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          whereWeWork: { ...cmsContent.whereWeWork, kicker: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">শিরোনাম</label>
                    <input
                      type="text"
                      value={cmsContent.whereWeWork.title}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          whereWeWork: { ...cmsContent.whereWeWork, title: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">বিবরণ</label>
                    <textarea
                      rows={2}
                      value={cmsContent.whereWeWork.description}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          whereWeWork: { ...cmsContent.whereWeWork, description: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-3">
                    <label className="block text-xs font-medium text-slate-700 mb-1">কর্মক্ষেত্র ছবির URL / আপলোড</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={cmsContent.whereWeWork.imageUrl}
                        onChange={(e) =>
                          setCmsContent({
                            ...cmsContent,
                            whereWeWork: { ...cmsContent.whereWeWork, imageUrl: e.target.value },
                          })
                        }
                        className="flex-1 min-w-0 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                      <label className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer shrink-0 inline-flex items-center">
                        <Upload className="w-3.5 h-3.5" />
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            readImageFileToDataUrl(file, (dataUrl) =>
                              setCmsContent({
                                ...cmsContent,
                                whereWeWork: { ...cmsContent.whereWeWork, imageUrl: dataUrl },
                              })
                            );
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">অঞ্চল / শাখা তালিকা</span>
                    <button
                      type="button"
                      onClick={() =>
                        setCmsContent({
                          ...cmsContent,
                          whereWeWork: {
                            ...cmsContent.whereWeWork,
                            regions: [...cmsContent.whereWeWork.regions, 'নতুন কার্যক্রম এলাকা'],
                          },
                        })
                      }
                      className="text-xs font-semibold text-[#0B5D38] hover:underline inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      অঞ্চল যোগ করুন
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {cmsContent.whereWeWork.regions.map((reg, idx) => (
                      <div key={idx} className="flex gap-2">
                        <input
                          type="text"
                          value={reg}
                          onChange={(e) => {
                            const next = [...cmsContent.whereWeWork.regions];
                            next[idx] = e.target.value;
                            setCmsContent({
                              ...cmsContent,
                              whereWeWork: { ...cmsContent.whereWeWork, regions: next },
                            });
                          }}
                          className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
                        />
                        {cmsContent.whereWeWork.regions.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCmsContent({
                                ...cmsContent,
                                whereWeWork: {
                                  ...cmsContent.whereWeWork,
                                  regions: cmsContent.whereWeWork.regions.filter((_, i) => i !== idx),
                                },
                              })
                            }
                            className="px-2.5 text-red-600 hover:bg-red-50 rounded-lg"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 6. Contact & Payment Merchant Details */}
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">৬. যোগাযোগ ও ডিজিটাল পেমেন্ট নম্বর</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">যোগাযোগ শিরোনাম</label>
                    <input
                      type="text"
                      value={cmsContent.contact.title}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, contact: { ...cmsContent.contact, title: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">অফিস সময়সূচি</label>
                    <input
                      type="text"
                      value={cmsContent.contact.hours}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, contact: { ...cmsContent.contact, hours: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">সংক্ষিপ্ত বার্তা</label>
                    <input
                      type="text"
                      value={cmsContent.contact.description}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          contact: { ...cmsContent.contact, description: e.target.value },
                        })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">কার্যালয়ের ঠিকানা</label>
                    <input
                      type="text"
                      value={cmsContent.contact.address}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, contact: { ...cmsContent.contact, address: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">ফোন নম্বর</label>
                    <input
                      type="text"
                      value={cmsContent.contact.phone}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, contact: { ...cmsContent.contact, phone: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">হোয়াটসঅ্যাপ নম্বর</label>
                    <input
                      type="text"
                      value={cmsContent.contact.whatsapp}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, contact: { ...cmsContent.contact, whatsapp: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">অফিস ইমেইল</label>
                    <input
                      type="email"
                      value={cmsContent.contact.email}
                      onChange={(e) =>
                        setCmsContent({ ...cmsContent, contact: { ...cmsContent.contact, email: e.target.value } })
                      }
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">বিকাশ মার্চেন্ট</label>
                      <input
                        type="text"
                        value={cmsContent.contact.bkashMerchant}
                        onChange={(e) =>
                          setCmsContent({
                            ...cmsContent,
                            contact: { ...cmsContent.contact, bkashMerchant: e.target.value },
                          })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">নগদ মার্চেন্ট</label>
                      <input
                        type="text"
                        value={cmsContent.contact.nagadMerchant}
                        onChange={(e) =>
                          setCmsContent({
                            ...cmsContent,
                            contact: { ...cmsContent.contact, nagadMerchant: e.target.value },
                          })
                        }
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">রকেট নম্বর</label>
                      <input
                        type="text"
                        value={cmsContent.contact.rocketMerchant || ''}
                        onChange={(e) =>
                          setCmsContent({
                            ...cmsContent,
                            contact: { ...cmsContent.contact, rocketMerchant: e.target.value },
                          })
                        }
                        placeholder="01972-807001-5"
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div className="md:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">ব্যাংক অ্যাকাউন্ট বিবরণ</label>
                    <input
                      type="text"
                      value={cmsContent.contact.bankDetails || ''}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          contact: { ...cmsContent.contact, bankDetails: e.target.value },
                        })
                      }
                      placeholder="সোনালী ব্যাংক, বন্দর শাখা · হিসাব নং: ..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">বাংলা QR মার্চেন্ট আইডি</label>
                    <input
                      type="text"
                      value={cmsContent.contact.banglaQrMerchant || ''}
                      onChange={(e) =>
                        setCmsContent({
                          ...cmsContent,
                          contact: { ...cmsContent.contact, banglaQrMerchant: e.target.value },
                        })
                      }
                      placeholder="SURJODOY-BD-1400"
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">নিজস্ব বাংলা QR ছবি (ঐচ্ছিক)</label>
                    <div className="flex gap-2">
                      <label className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer">
                        <ImageIcon className="w-3.5 h-3.5" />
                        {cmsContent.contact.banglaQrImageUrl ? 'QR ছবি পরিবর্তন করুন' : 'QR কোড ছবি আপলোড'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            readImageFileToDataUrl(f, (dataUrl) =>
                              setCmsContent({
                                ...cmsContent,
                                contact: { ...cmsContent.contact, banglaQrImageUrl: dataUrl },
                              })
                            );
                          }}
                        />
                      </label>
                      {cmsContent.contact.banglaQrImageUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            setCmsContent({
                              ...cmsContent,
                              contact: { ...cmsContent.contact, banglaQrImageUrl: '' },
                            })
                          }
                          className="px-3 py-2 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded-lg"
                        >
                          সরান
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={cmsSaving}
                  className="px-6 py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg inline-flex items-center gap-2 disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  {cmsSaving ? 'সংরক্ষণ হচ্ছে...' : 'সকল পরিবর্তন প্রকাশ করুন'}
                </button>
              </div>
            </form>
          )}

          {/* TAB 8: TEAM & ACCESS CONTROL (Admin & Hidden Superadmin) */}
          {activeTab === 'roles' && isAdminAccess && (
            <div className="space-y-6">
              {teamActionMsg && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900 flex items-center justify-between">
                  <span>{teamActionMsg}</span>
                  <button type="button" onClick={() => setTeamActionMsg('')} className="text-emerald-700 hover:text-emerald-900">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <form onSubmit={handleCreateTeamUser} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">নতুন এডমিন / স্টাফ / ভিউয়ার যুক্ত করুন</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    প্রয়োজন অনুযায়ী এডমিন, স্টাফ বা ভিউয়ার এক্সেস তৈরি করুন এবং যেকোনো সময় পরিবর্তন বা বাদ দিন।
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <input
                    type="text"
                    required
                    placeholder="পূর্ণ নাম"
                    value={newTeamUser.fullName}
                    onChange={(e) => setNewTeamUser({ ...newTeamUser, fullName: e.target.value })}
                    className="px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="email"
                    placeholder="ইমেইল ঠিকানা"
                    value={newTeamUser.email}
                    onChange={(e) => setNewTeamUser({ ...newTeamUser, email: e.target.value })}
                    className="px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="ইউজারনেম"
                    value={newTeamUser.username}
                    onChange={(e) => setNewTeamUser({ ...newTeamUser, username: e.target.value })}
                    className="px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="text"
                    placeholder="মোবাইল নম্বর"
                    value={newTeamUser.phone}
                    onChange={(e) => setNewTeamUser({ ...newTeamUser, phone: e.target.value })}
                    className="px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                  <input
                    type="password"
                    required
                    minLength={6}
                    placeholder="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)"
                    value={newTeamUser.password}
                    onChange={(e) => setNewTeamUser({ ...newTeamUser, password: e.target.value })}
                    className="px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                  <select
                    value={newTeamUser.role}
                    onChange={(e) =>
                      setNewTeamUser({ ...newTeamUser, role: e.target.value as typeof newTeamUser.role })
                    }
                    className="px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  >
                    <option value="admin">এডমিন (সম্পূর্ণ ব্যবস্থাপনা)</option>
                    <option value="staff">স্টাফ (কিস্তি ও গ্রাহক এন্ট্রি)</option>
                    <option value="viewer">ভিউয়ার (শুধু দেখার এক্সেস)</option>
                    {isSuperadmin && <option value="superadmin">সিস্টেম অ্যাডমিন</option>}
                  </select>
                </div>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg"
                >
                  ইউজার তৈরি করুন
                </button>
              </form>

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200">
                  <h3 className="text-sm font-semibold text-slate-900">সিস্টেমের ব্যবহারকারী ও রোল নিয়ন্ত্রণ</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-3">নাম</th>
                        <th className="px-4 py-3">ইমেইল / ইউজারনেম</th>
                        <th className="px-4 py-3">রোল পরিবর্তন</th>
                        <th className="px-4 py-3">অবস্থা</th>
                        <th className="px-4 py-3 text-right">ব্যবস্থা</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {teamUsers.map((u) => {
                        const isSelf = u.id === authUser.id;
                        const isProtected = u.email?.toLowerCase() === 'burhanuddinrony@gmail.com';
                        return (
                          <tr key={u.id} className="hover:bg-slate-50">
                            <td className="px-4 py-3 font-semibold">{u.full_name}</td>
                            <td className="px-4 py-3 font-mono text-slate-600">
                              {u.email || u.username || u.phone}
                            </td>
                            <td className="px-4 py-3">
                              <select
                                value={u.role}
                                disabled={isProtected}
                                onChange={(e) => handleUpdateUserRole(u.id, e.target.value, u.is_active)}
                                className="px-2 py-1 text-xs bg-slate-50 border border-slate-300 rounded"
                              >
                                {isSuperadmin && <option value="superadmin">superadmin</option>}
                                <option value="admin">এডমিন (admin)</option>
                                <option value="staff">স্টাফ (staff)</option>
                                <option value="viewer">ভিউয়ার (viewer)</option>
                                <option value="investor">বিনিয়োগকারী (investor)</option>
                                <option value="member">গ্রাহক (member)</option>
                              </select>
                            </td>
                            <td className="px-4 py-3">
                              <button
                                type="button"
                                disabled={isProtected}
                                onClick={() => handleUpdateUserRole(u.id, u.role, u.is_active === 1 ? 0 : 1)}
                                className={`px-2.5 py-1 rounded text-xs font-semibold ${
                                  u.is_active === 1 ? 'bg-emerald-50 text-[#0B5D38]' : 'bg-red-50 text-red-700'
                                }`}
                              >
                                {u.is_active === 1 ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                              </button>
                            </td>
                            <td className="px-4 py-3 text-right">
                              {!isSelf && !isProtected ? (
                                confirmDeleteUserId === u.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteTeamUser(u.id)}
                                      className="px-2.5 py-1 text-[11px] font-semibold bg-red-600 text-white rounded hover:bg-red-700"
                                    >
                                      নিশ্চিত মুছুন
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteUserId(null)}
                                      className="px-2 py-1 text-[11px] bg-slate-100 text-slate-700 rounded"
                                    >
                                      বাতিল
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUserId(u.id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 bg-red-50 hover:bg-red-100 rounded"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    বাদ দিন
                                  </button>
                                )
                              ) : (
                                <span className="text-[11px] text-slate-400">চলমান</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Change Own Password */}
              <form onSubmit={handleChangeMyPassword} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <h3 className="text-sm font-bold text-slate-900">নিজের অ্যাকাউন্টের পাসওয়ার্ড পরিবর্তন</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">বর্তমান পাসওয়ার্ড</label>
                    <input
                      type="password"
                      required
                      value={pwForm.currentPassword}
                      onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">নতুন পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={pwForm.newPassword}
                      onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg h-[38px]"
                  >
                    পাসওয়ার্ড পরিবর্তন করুন
                  </button>
                </div>
                {pwMsg && <div className="text-xs font-medium text-[#0B5D38]">{pwMsg}</div>}
              </form>
            </div>
          )}

          {/* TAB 9: SUPERADMIN SQL & IT CONSOLE */}
          {activeTab === 'sql' && isSuperadmin && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-500">
                    <Database className="w-4 h-4 text-[#0B5D38]" />
                    Supabase প্রজেক্ট সংযোগ
                  </div>
                  <div className="text-xs font-mono text-slate-800 break-all">{SUPABASE_URL}</div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={async () => setSupabaseCheck(await checkSupabaseConnectivity())}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0B5D38] rounded-lg"
                    >
                      সংযোগ পরীক্ষা করুন
                    </button>
                    {supabaseCheck && (
                      <span className={`text-xs ${supabaseCheck.connected ? 'text-[#0B5D38]' : 'text-red-600'}`}>
                        {supabaseCheck.detail}
                      </span>
                    )}
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-2">
                  <div className="text-xs font-semibold text-slate-500">ডাটাবেজ ও সার্ভার</div>
                  <div className="text-xs font-mono text-slate-800">
                    {itInfo?.dbEngine === 'postgres'
                      ? 'Supabase PostgreSQL (সংযুক্ত)'
                      : `SQLite WAL (${itInfo?.dbPath || 'data/surjodoy.db'})`}
                  </div>
                  {itInfo?.dbEngine !== 'postgres' && (
                    <div className="text-[11px] text-amber-700">
                      স্থায়ী Supabase টেবিলের জন্য Vercel Env-এ POSTGRES_URL / DATABASE_URL যোগ করুন।
                    </div>
                  )}
                  <div className="text-xs font-mono text-slate-600">Node: {itInfo?.nodeVersion}</div>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between">
                  <div className="text-xs font-semibold text-slate-500">পূর্ণাঙ্গ ডাটাবেজ ব্যাকআপ</div>
                  <button
                    type="button"
                    onClick={handleDownloadBackup}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg mt-2"
                  >
                    <Download className="w-4 h-4" />
                    JSON ব্যাকআপ ডাউনলোড
                  </button>
                </div>
              </div>

              {/* SQL Query Explorer */}
              <form onSubmit={handleRunSql} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">সিস্টেম SQL এক্সপ্লোরার</h3>
                    <p className="text-xs text-slate-500">নিরাপদ রিড-অনলি SELECT / PRAGMA কোয়েরি চালান</p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'SELECT member_no, name, phone, status FROM members',
                      'SELECT loan_code, principal_amount, paid_amount, paid_installments, total_installments FROM loans',
                      'SELECT investor_code, full_name, invested_amount, share_percent FROM investors',
                    ].map((preset, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setSqlQuery(preset)}
                        className="px-2.5 py-1 text-[11px] font-mono bg-slate-100 hover:bg-slate-200 rounded text-slate-700"
                      >
                        প্রিসেট {toBanglaDigits(i + 1)}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={3}
                  value={sqlQuery}
                  onChange={(e) => setSqlQuery(e.target.value)}
                  className="w-full p-3 text-xs font-mono bg-slate-900 text-emerald-300 rounded-lg border border-slate-700"
                />

                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg"
                  >
                    কোয়েরি চালান
                  </button>
                  {sqlError && <span className="text-xs text-red-600 font-mono">{sqlError}</span>}
                </div>

                {sqlRows.length > 0 && (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-80">
                    <table className="w-full text-xs text-left font-mono">
                      <thead className="bg-slate-100 text-slate-700 sticky top-0">
                        <tr>
                          {Object.keys(sqlRows[0]).map((col) => (
                            <th key={col} className="px-3 py-2 border-b border-slate-200">
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {sqlRows.map((r, i) => (
                          <tr key={i}>
                            {Object.values(r).map((val, j) => (
                              <td key={j} className="px-3 py-2 whitespace-nowrap">
                                {String(val ?? '')}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </form>

              {/* Tables & Supabase DDL */}
              {itInfo && (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <h4 className="text-sm font-bold text-slate-900">ডাটাবেজ টেবিলসমূহ</h4>
                    <div className="space-y-2 text-xs">
                      {itInfo.tables.map((t) => (
                        <div key={t.name} className="flex items-center justify-between py-1.5 border-b border-slate-100">
                          <span className="font-mono font-semibold text-slate-800">{t.name}</span>
                          <span className="font-mono text-slate-500">{toBanglaDigits(t.count)} সারি</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold text-slate-900">Supabase PostgreSQL Migration DDL</h4>
                      <button
                        type="button"
                        onClick={() => navigator.clipboard.writeText(itInfo.supabaseDdl)}
                        className="text-xs text-[#0B5D38] font-semibold hover:underline"
                      >
                        SQL কপি করুন
                      </button>
                    </div>
                    <pre className="p-3 bg-slate-900 text-slate-200 rounded-lg text-[11px] font-mono overflow-x-auto max-h-60">
                      {itInfo.supabaseDdl}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Add Member Modal */}
      {addMemberOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-xl overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">নতুন গ্রাহক ও ঋণ নিবন্ধন</h3>
              <button type="button" onClick={() => setAddMemberOpen(false)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateMember} className="p-5 space-y-3 text-xs">
              <div className="flex items-center gap-4 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <AvatarImg src={newMember.photoUrl} name={newMember.name || 'নতুন গ্রাহক'} sizeClass="w-14 h-14" />
                <div className="flex-1 space-y-1.5">
                  <div className="font-semibold text-slate-800">গ্রাহকের ছবি আপলোড (ঐচ্ছিক)</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer font-medium">
                      <Camera className="w-3.5 h-3.5 text-[#0B5D38]" />
                      ছবি নির্বাচন করুন
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          const compressed = await compressImageToDataUrl(f);
                          setNewMember({ ...newMember, photoUrl: compressed });
                        }}
                      />
                    </label>
                    {newMember.photoUrl && (
                      <button
                        type="button"
                        onClick={() => setNewMember({ ...newMember, photoUrl: '' })}
                        className="text-red-600 hover:underline"
                      >
                        মুছুন
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">সদস্য নং (খালি রাখলে অটো তৈরি)</label>
                  <input
                    type="text"
                    value={newMember.memberNo}
                    onChange={(e) => setNewMember({ ...newMember, memberNo: e.target.value })}
                    placeholder="যেমন: SRJ-1007"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">গ্রাহকের পূর্ণ নাম *</label>
                  <input
                    type="text"
                    required
                    value={newMember.name}
                    onChange={(e) => setNewMember({ ...newMember, name: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">পিতা / স্বামীর নাম</label>
                  <input
                    type="text"
                    value={newMember.fatherOrHusband}
                    onChange={(e) => setNewMember({ ...newMember, fatherOrHusband: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">মোবাইল নম্বর *</label>
                  <input
                    type="text"
                    required
                    value={newMember.phone}
                    onChange={(e) => setNewMember({ ...newMember, phone: e.target.value })}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">NID নম্বর</label>
                  <input
                    type="text"
                    value={newMember.nid}
                    onChange={(e) => setNewMember({ ...newMember, nid: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">পেশা</label>
                  <input
                    type="text"
                    value={newMember.occupation}
                    onChange={(e) => setNewMember({ ...newMember, occupation: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-slate-600 mb-1">ঠিকানা</label>
                  <input
                    type="text"
                    value={newMember.address}
                    onChange={(e) => setNewMember({ ...newMember, address: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="font-semibold text-slate-800">
                  প্রাথমিক ঋণ তথ্য (নিয়ম: প্রতিটি ঋণ ১২ মাসের কিস্তিতে; ০ দিলে শুধু সদস্য তৈরি হবে)
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-slate-600 mb-1">আসল টাকা</label>
                    <input
                      type="number"
                      value={newMember.principalAmount}
                      onChange={(e) => setNewMember({ ...newMember, principalAmount: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">সার্ভিস চার্জ (%)</label>
                    <input
                      type="number"
                      value={newMember.interestRate}
                      onChange={(e) => setNewMember({ ...newMember, interestRate: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">কিস্তি সংখ্যা (১২ মাস)</label>
                    <input
                      type="number"
                      min={1}
                      value={newMember.totalInstallments}
                      onChange={(e) => setNewMember({ ...newMember, totalInstallments: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 mb-1">কিস্তির ধরন</label>
                    <select
                      value={newMember.frequency}
                      onChange={(e) => setNewMember({ ...newMember, frequency: e.target.value })}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                    >
                      <option value="monthly">মাসিক (১২ মাস)</option>
                      <option value="weekly">সাপ্তাহিক</option>
                      <option value="daily">দৈনিক</option>
                    </select>
                  </div>
                </div>
                {Number(newMember.principalAmount) > 0 && Number(newMember.totalInstallments) > 0 && (() => {
                  const p = Number(newMember.principalAmount);
                  const r = Number(newMember.interestRate || 0);
                  const n = Math.max(1, Number(newMember.totalInstallments));
                  const total = Math.round(p * (1 + r / 100));
                  const per = Math.round(total / n);
                  return (
                    <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-[#0B5D38] font-mono tabular-nums space-y-1">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span>মোট প্রদেয়: {formatBDT(total)}</span>
                        <span>
                          প্রতি কিস্তি ({toBanglaDigits(n)}টি): <strong>{formatBDT(per)}</strong>
                        </span>
                      </div>
                      {overview && (() => {
                        const cur = overview.summary.currentBalance || 0;
                        const after = cur - p;
                        return (
                          <div className="pt-1 border-t border-emerald-200/70 flex flex-wrap justify-between gap-2 text-slate-700">
                            <span>হাতে নগদ প্রভাব:</span>
                            <span>
                              {cur < 0 ? '-' : ''}
                              {formatBDT(Math.abs(cur))} →{' '}
                              <strong className={after < 0 ? 'text-red-700' : 'text-[#0B5D38]'}>
                                {after < 0 ? '-' : ''}
                                {formatBDT(Math.abs(after))}
                              </strong>
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}
              </div>

              {modalError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {modalError}
                </div>
              )}

              <button
                type="submit"
                disabled={submittingAction}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg disabled:opacity-60"
              >
                {submittingAction ? 'সংরক্ষণ হচ্ছে...' : 'গ্রাহক সংরক্ষণ করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Collect Installment Modal */}
      {collectTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">কিস্তি আদায় এন্ট্রি</h3>
                <p className="text-xs text-slate-500">
                  {collectTarget.member.name} ({collectTarget.member.member_no}) · {collectTarget.loan.loan_code}
                </p>
              </div>
              <button type="button" onClick={() => setCollectTarget(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCollectInstallment} className="p-5 space-y-4 text-xs overflow-y-auto">
              <div>
                <label className="block text-slate-700 font-medium mb-1">আদায়কৃত টাকা (৳)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={collectAmount}
                  onChange={(e) => setCollectAmount(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-medium mb-1">মাধ্যম</label>
                  <select
                    value={collectMethod}
                    onChange={(e) => setCollectMethod(e.target.value as typeof collectMethod)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  >
                    <option value="cash">নগদ (Cash)</option>
                    <option value="bkash">বিকাশ</option>
                    <option value="nagad">নগদ (Nagad)</option>
                    <option value="rocket">রকেট</option>
                    <option value="bank">ব্যাংক</option>
                    <option value="bangla_qr">বাংলা QR</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 font-medium mb-1">TrxID (যদি থাকে)</label>
                  <input
                    type="text"
                    value={collectTrxId}
                    onChange={(e) => setCollectTrxId(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-700 font-medium mb-1">মন্তব্য</label>
                <input
                  type="text"
                  value={collectNotes}
                  onChange={(e) => setCollectNotes(e.target.value)}
                  placeholder="নিয়মিত কিস্তি"
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              {modalError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {modalError}
                </div>
              )}
              <button
                type="submit"
                disabled={submittingAction}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg disabled:opacity-60"
              >
                {submittingAction ? 'জমা হচ্ছে...' : 'কিস্তি জমা ও রসিদ প্রিন্ট করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Issue Loan Modal */}
      {issueLoanMember && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-900">নতুন ঋণ ইস্যু — {issueLoanMember.name}</h3>
                <p className="text-[11px] text-slate-500">নিয়ম অনুযায়ী ১২ মাসের মাসিক কিস্তি নির্ধারিত</p>
              </div>
              <button type="button" onClick={() => setIssueLoanMember(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleIssueLoan} className="p-5 space-y-3 text-xs overflow-y-auto">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">মূল ঋণ (৳)</label>
                  <input
                    type="number"
                    required
                    value={newLoanForm.principalAmount}
                    onChange={(e) => setNewLoanForm({ ...newLoanForm, principalAmount: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">সার্ভিস চার্জ (%)</label>
                  <input
                    type="number"
                    required
                    value={newLoanForm.interestRate}
                    onChange={(e) => setNewLoanForm({ ...newLoanForm, interestRate: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">মোট কিস্তি সংখ্যা (১২ মাস)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    value={newLoanForm.totalInstallments}
                    onChange={(e) => setNewLoanForm({ ...newLoanForm, totalInstallments: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">কিস্তির ধরন</label>
                  <select
                    value={newLoanForm.frequency}
                    onChange={(e) => setNewLoanForm({ ...newLoanForm, frequency: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  >
                    <option value="monthly">মাসিক (১২ মাস)</option>
                    <option value="weekly">সাপ্তাহিক</option>
                    <option value="daily">দৈনিক</option>
                  </select>
                </div>
              </div>
              {Number(newLoanForm.principalAmount) > 0 && Number(newLoanForm.totalInstallments) > 0 && (() => {
                const p = Number(newLoanForm.principalAmount);
                const r = Number(newLoanForm.interestRate || 0);
                const n = Math.max(1, Number(newLoanForm.totalInstallments));
                const total = Math.round(p * (1 + r / 100));
                const per = Math.round(total / n);
                return (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-[11px] text-[#0B5D38] font-mono tabular-nums space-y-1">
                    <div className="flex justify-between">
                      <span>মোট প্রদেয়: {formatBDT(total)}</span>
                      <span>
                        প্রতি কিস্তি: <strong>{formatBDT(per)}</strong>
                      </span>
                    </div>
                    {overview && (() => {
                      const cur = overview.summary.currentBalance || 0;
                      const after = cur - p;
                      return (
                        <div className="pt-1 border-t border-emerald-200/70 flex justify-between text-slate-700">
                          <span>হাতে নগদ প্রভাব:</span>
                          <span>
                            {cur < 0 ? '-' : ''}
                            {formatBDT(Math.abs(cur))} →{' '}
                            <strong className={after < 0 ? 'text-red-700' : 'text-[#0B5D38]'}>
                              {after < 0 ? '-' : ''}
                              {formatBDT(Math.abs(after))}
                            </strong>
                          </span>
                        </div>
                      );
                    })()}
                  </div>
                );
              })()}
              <div>
                <label className="block text-slate-600 mb-1">ঋণের উদ্দেশ্য</label>
                <input
                  type="text"
                  value={newLoanForm.purpose}
                  onChange={(e) => setNewLoanForm({ ...newLoanForm, purpose: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              {modalError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {modalError}
                </div>
              )}
              <button
                type="submit"
                disabled={submittingAction}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg disabled:opacity-60"
              >
                {submittingAction ? 'অনুমোদন হচ্ছে...' : 'ঋণ অনুমোদন করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Investor Modal */}
      {addInvestorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">নতুন বিনিয়োগকারী প্রোফাইল</h3>
              <button type="button" onClick={() => setAddInvestorOpen(false)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateInvestor} className="p-5 space-y-3 text-xs">
              <div className="flex items-center gap-3 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <AvatarImg src={newInv.photoUrl} name={newInv.fullName || 'বিনিয়োগকারী'} sizeClass="w-12 h-12" />
                <div className="flex-1 space-y-1">
                  <div className="font-semibold text-slate-800">প্রোফাইল ছবি (ঐচ্ছিক)</div>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 rounded-md cursor-pointer">
                    <Camera className="w-3.5 h-3.5 text-[#0B5D38]" />
                    ছবি আপলোড
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const compressed = await compressImageToDataUrl(f);
                        setNewInv({ ...newInv, photoUrl: compressed });
                      }}
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">পূর্ণ নাম *</label>
                <input
                  type="text"
                  required
                  value={newInv.fullName}
                  onChange={(e) => setNewInv({ ...newInv, fullName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">মোবাইল</label>
                  <input
                    type="text"
                    value={newInv.phone}
                    onChange={(e) => setNewInv({ ...newInv, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">ইমেইল</label>
                  <input
                    type="email"
                    value={newInv.email}
                    onChange={(e) => setNewInv({ ...newInv, email: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">ইউজারনেম (খালি রাখলে অটো)</label>
                  <input
                    type="text"
                    value={newInv.username}
                    onChange={(e) => setNewInv({ ...newInv, username: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">পাসওয়ার্ড (খালি রাখলে অটো)</label>
                  <input
                    type="text"
                    value={newInv.password}
                    onChange={(e) => setNewInv({ ...newInv, password: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">বিনিয়োগ মূলধন (৳)</label>
                  <input
                    type="number"
                    required
                    value={newInv.investedAmount}
                    onChange={(e) => setNewInv({ ...newInv, investedAmount: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">শেয়ার (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={newInv.sharePercent}
                    onChange={(e) => setNewInv({ ...newInv, sharePercent: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              {modalError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {modalError}
                </div>
              )}
              <button
                type="submit"
                disabled={submittingAction}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg disabled:opacity-60"
              >
                {submittingAction ? 'তৈরি হচ্ছে...' : 'বিনিয়োগকারী তৈরি করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Edit Investor Profile & Photo Modal */}
      {editInvestorTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                বিনিয়োগকারী প্রোফাইল এডিট — {editInvestorTarget.investor_code}
              </h3>
              <button type="button" onClick={() => setEditInvestorTarget(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveInvestorProfile} className="p-5 space-y-3 text-xs">
              <div className="flex items-center gap-4 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <AvatarImg src={editInvForm.photoUrl} name={editInvForm.fullName} sizeClass="w-14 h-14" />
                <div className="flex-1 space-y-1.5">
                  <div className="font-semibold text-slate-800">প্রোফাইল ছবি পরিবর্তন</div>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer">
                    <Camera className="w-3.5 h-3.5 text-[#0B5D38]" />
                    নতুন ছবি আপলোড
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const compressed = await compressImageToDataUrl(f);
                        setEditInvForm({ ...editInvForm, photoUrl: compressed });
                      }}
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">পূর্ণ নাম *</label>
                <input
                  type="text"
                  required
                  value={editInvForm.fullName}
                  onChange={(e) => setEditInvForm({ ...editInvForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">পিতার নাম</label>
                  <input
                    type="text"
                    value={editInvForm.fatherName}
                    onChange={(e) => setEditInvForm({ ...editInvForm, fatherName: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">NID নম্বর</label>
                  <input
                    type="text"
                    value={editInvForm.nid}
                    onChange={(e) => setEditInvForm({ ...editInvForm, nid: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">মোবাইল</label>
                  <input
                    type="text"
                    value={editInvForm.phone}
                    onChange={(e) => setEditInvForm({ ...editInvForm, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">ইমেইল</label>
                  <input
                    type="email"
                    value={editInvForm.email}
                    onChange={(e) => setEditInvForm({ ...editInvForm, email: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              {modalError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {modalError}
                </div>
              )}
              <button
                type="submit"
                disabled={submittingAction}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg disabled:opacity-60"
              >
                {submittingAction ? 'সংরক্ষণ হচ্ছে...' : 'পরিবর্তন সংরক্ষণ করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Investor Transaction Modal */}
      {invTxTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">লেনদেন এন্ট্রি — {invTxTarget.full_name}</h3>
              <button type="button" onClick={() => setInvTxTarget(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleInvestorTx} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 mb-1">ধরন</label>
                <select
                  value={invTxForm.txType}
                  onChange={(e) => setInvTxForm({ ...invTxForm, txType: e.target.value as typeof invTxForm.txType })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                >
                  <option value="savings">মাসিক সঞ্চয় জমা</option>
                  <option value="deposit">নতুন মূলধন জমা</option>
                  <option value="profit">লভ্যাংশ বণ্টন</option>
                  <option value="withdrawal">লভ্যাংশ উত্তোলন</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 mb-1">পরিমাণ (৳)</label>
                <input
                  type="number"
                  required
                  min={1}
                  value={invTxForm.amount}
                  onChange={(e) => setInvTxForm({ ...invTxForm, amount: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 mb-1">বিবরণ</label>
                <input
                  type="text"
                  value={invTxForm.note}
                  onChange={(e) => setInvTxForm({ ...invTxForm, note: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              {modalError && (
                <div className="p-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
                  {modalError}
                </div>
              )}
              <button
                type="submit"
                disabled={submittingAction}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg disabled:opacity-60"
              >
                {submittingAction ? 'যুক্ত হচ্ছে...' : 'হিসাবে যুক্ত করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Rich Clickable Customer Profile, Loan History & Repeat Loan Modal */}
      {detailMember && (() => {
        const memberLoans = detailMember.loans || [];
        const allInsts = detailMember.recentInstallments || [];
        const userType = getMemberUserType(detailMember);
        const lifetimePrincipal = memberLoans.reduce((s, l) => s + Number(l.principal_amount || 0), 0);
        const lifetimePayable = memberLoans.reduce((s, l) => s + Number(l.total_payable || 0), 0);
        const lifetimePaid = memberLoans.reduce((s, l) => s + Number(l.paid_amount || 0), 0);
        const lifetimeDue = Math.max(0, lifetimePayable - lifetimePaid);
        const primaryLoan = memberLoans.find((l) => l.status !== 'closed') || memberLoans[0];
        const filteredInsts =
          profileLoanFilter === 'all'
            ? allInsts
            : allInsts.filter((ins) => ins.loan_id === profileLoanFilter);
        const cleanDigitsPhone = detailMember.phone.replace(/\D/g, '');
        const waNumber = cleanDigitsPhone.startsWith('0') ? `88${cleanDigitsPhone}` : cleanDigitsPhone;
        const waText = encodeURIComponent(
          `সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প: প্রিয় ${detailMember.name} (${detailMember.member_no}), আপনার বর্তমান বকেয়া ${formatBDT(lifetimeDue)}। নিয়মিত কিস্তি পরিশোধের জন্য ধন্যবাদ।`
        );

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col">
              {/* Profile Header */}
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3.5">
                  <div className="relative shrink-0">
                    <AvatarImg src={detailMember.photo_url} name={detailMember.name} sizeClass="w-14 h-14" />
                    {canMutate && (
                      <label
                        title="গ্রাহকের ছবি আপলোড/পরিবর্তন করুন"
                        className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#0B5D38] text-white flex items-center justify-center border-2 border-white shadow-xs cursor-pointer hover:bg-[#074227]"
                      >
                        <Camera className="w-3 h-3" />
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleQuickMemberPhotoUpload(detailMember.id, e.target.files?.[0])}
                        />
                      </label>
                    )}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-slate-900">{detailMember.name}</h3>
                      <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${userType.toneClass}`}>
                        {userType.label}
                      </span>
                      <PaidDueSeal
                        status={lifetimeDue <= 0 ? 'paid' : lifetimePaid > 0 ? 'partial' : 'due'}
                        dueAmount={lifetimeDue}
                        compact
                      />
                    </div>
                    <p className="text-xs text-slate-600 font-mono mt-0.5">
                      {detailMember.member_no} · {toBanglaDigits(detailMember.phone)}
                      {detailMember.address ? ` · ${detailMember.address}` : ''}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      {detailMember.father_or_husband ? `পিতা/স্বামী: ${detailMember.father_or_husband} · ` : ''}
                      {detailMember.occupation ? `পেশা: ${detailMember.occupation} · ` : ''}
                      {detailMember.nid ? `NID: ${toBanglaDigits(detailMember.nid)} · ` : ''}
                      যোগদান: {formatBanglaDate(detailMember.joined_at)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <a
                    href={`tel:${detailMember.phone}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                  >
                    <Phone className="w-3.5 h-3.5 text-[#0B5D38]" />
                    কল
                  </a>
                  <a
                    href={`https://wa.me/${waNumber}?text=${waText}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#0B5D38] bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp
                  </a>
                  {canMutate && (
                    <button
                      type="button"
                      onClick={() => handleResetMemberCreds(detailMember)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      লগইন পাসওয়ার্ড
                    </button>
                  )}
                  {canMutate && (
                    <button
                      type="button"
                      onClick={() => setEditingMemberProfile((v) => !v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      {editingMemberProfile ? 'বাতিল' : 'তথ্য ও ছবি এডিট'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDetailMember(null)}
                    className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-5 overflow-y-auto space-y-5 text-xs">
                {profileActionMsg && (
                  <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-[#0B5D38] font-semibold rounded-lg">
                    {profileActionMsg}
                  </div>
                )}

                {memberCredReveal && (
                  <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5 text-xs text-amber-950">
                      <div className="font-bold">গ্রাহক পোর্টাল (/member) লগইন তথ্য</div>
                      <div className="font-mono">
                        ইউজার আইডি: <strong>{memberCredReveal.memberNo}</strong> অথবা মোবাইল:{' '}
                        <strong>{memberCredReveal.phone}</strong> · পাসওয়ার্ড:{' '}
                        <strong>{memberCredReveal.password}</strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          `আইডি: ${memberCredReveal.memberNo} / মোবাইল: ${memberCredReveal.phone} / পাসওয়ার্ড: ${memberCredReveal.password}`
                        );
                      }}
                      className="px-2.5 py-1 bg-white border border-amber-300 rounded-md text-amber-900 font-semibold"
                    >
                      কপি করুন
                    </button>
                  </div>
                )}

                {/* Inline Member Profile Editor */}
                {editingMemberProfile && (
                  <form
                    onSubmit={handleSaveMemberProfile}
                    className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-slate-900">গ্রাহকের প্রোফাইল ও ছবি হালনাগাদ</div>
                      <label className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg cursor-pointer font-semibold">
                        <Camera className="w-3.5 h-3.5 text-[#0B5D38]" />
                        ছবি আপলোড
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const compressed = await compressImageToDataUrl(f);
                            setEditMemberForm({ ...editMemberForm, photoUrl: compressed });
                          }}
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-slate-600 mb-1">পূর্ণ নাম *</label>
                        <input
                          type="text"
                          required
                          value={editMemberForm.name}
                          onChange={(e) => setEditMemberForm({ ...editMemberForm, name: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">পিতা / স্বামী</label>
                        <input
                          type="text"
                          value={editMemberForm.fatherOrHusband}
                          onChange={(e) => setEditMemberForm({ ...editMemberForm, fatherOrHusband: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">মোবাইল *</label>
                        <input
                          type="text"
                          required
                          value={editMemberForm.phone}
                          onChange={(e) => setEditMemberForm({ ...editMemberForm, phone: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">ইমেইল</label>
                        <input
                          type="email"
                          value={editMemberForm.email}
                          onChange={(e) => setEditMemberForm({ ...editMemberForm, email: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">এলাকা / ঠিকানা</label>
                        <input
                          type="text"
                          value={editMemberForm.address}
                          onChange={(e) => setEditMemberForm({ ...editMemberForm, address: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">পেশা</label>
                        <input
                          type="text"
                          value={editMemberForm.occupation}
                          onChange={(e) => setEditMemberForm({ ...editMemberForm, occupation: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 mb-1">NID নম্বর</label>
                        <input
                          type="text"
                          value={editMemberForm.nid}
                          onChange={(e) => setEditMemberForm({ ...editMemberForm, nid: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#0B5D38] text-white font-semibold rounded-lg hover:bg-[#074227]"
                    >
                      <Save className="w-3.5 h-3.5" />
                      তথ্য সংরক্ষণ করুন
                    </button>
                  </form>
                )}

                {/* Lifetime Summary Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="text-[11px] text-slate-500">সর্বমোট ঋণ ইতিহাস</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {toBanglaDigits(memberLoans.length)}টি ঋণ
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="text-[11px] text-slate-500">সর্বমোট গৃহীত আসল</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatBDT(lifetimePrincipal)}
                    </div>
                  </div>
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                    <div className="text-[11px] text-emerald-800">সর্বমোট পরিশোধিত</div>
                    <div className="text-base font-bold font-mono tabular-nums text-[#0B5D38] mt-1">
                      {formatBDT(lifetimePaid)}
                    </div>
                  </div>
                  <div className="p-3 bg-orange-50/70 border border-orange-200 rounded-xl">
                    <div className="text-[11px] text-orange-800">বর্তমান মোট বকেয়া</div>
                    <div className="text-base font-bold font-mono tabular-nums text-[#F58220] mt-1">
                      {formatBDT(lifetimeDue)}
                    </div>
                  </div>
                </div>

                {/* Quick Profile Action Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <UserCheck className="w-4 h-4 text-[#0B5D38]" />
                    ঋণের ইতিহাস ও ট্র্যাকিং ({toBanglaDigits(memberLoans.length)}টি)
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canMutate && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalError('');
                          setIssueLoanMember(detailMember);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        পুনরায় নতুন ঋণ দিন
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setPrintData({
                          member: detailMember,
                          loan: primaryLoan,
                          allLoans: memberLoans,
                          installment: allInsts[0],
                          allInstallments: allInsts,
                        })
                      }
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      পূর্ণাঙ্গ পাসবুক / বিবরণী প্রিন্ট
                    </button>
                  </div>
                </div>

                {/* All Loans Cards (Chronological / Latest First) */}
                <div className="space-y-3">
                  {memberLoans.length === 0 ? (
                    <div className="p-4 text-center text-slate-500 bg-slate-50 border border-slate-200 rounded-lg">
                      এই গ্রাহকের নামে এখনো কোনো ঋণ ইস্যু করা হয়নি।
                    </div>
                  ) : (
                    memberLoans.map((loan, idx) => {
                      const loanInsts = allInsts.filter((i) => i.loan_id === loan.id);
                      const instSum = loanInsts.reduce((s, i) => s + Number(i.amount || 0), 0);
                      const mismatch = Number(loan.paid_amount || 0) - instSum;
                      const pct =
                        loan.total_payable > 0
                          ? Math.min(100, Math.round((loan.paid_amount / loan.total_payable) * 100))
                          : 0;
                      const loanDue = Math.max(0, loan.total_payable - loan.paid_amount);

                      return (
                        <div
                          key={loan.id}
                          className={`p-4 rounded-xl border space-y-2.5 ${
                            loan.status === 'closed'
                              ? 'bg-slate-50/70 border-slate-200'
                              : 'bg-white border-emerald-200 shadow-xs'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 text-[10px] font-bold bg-slate-200 text-slate-700 rounded">
                                #{toBanglaDigits(memberLoans.length - idx)}ম ঋণ
                              </span>
                              <span className="font-mono font-bold text-sm text-[#0B5D38]">{loan.loan_code}</span>
                              <span className="text-[11px] text-slate-500">
                                শুরু: {formatBanglaDate(loan.start_date)}
                              </span>
                            </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                                    loan.status === 'closed'
                                      ? 'bg-emerald-50 text-[#0B5D38]'
                                      : loan.status === 'overdue'
                                      ? 'bg-red-50 text-red-700'
                                      : 'bg-sky-50 text-sky-800'
                                  }`}
                                >
                                  {loan.status === 'closed'
                                    ? 'সম্পূর্ণ পরিশোধিত'
                                    : loan.status === 'overdue'
                                    ? 'বকেয়া / বিলম্বিত'
                                    : 'চলমান ঋণ'}
                                </span>
                                {canMutate && loan.status !== 'closed' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setModalError('');
                                      setCollectTarget({ member: detailMember, loan });
                                      setCollectAmount(String(loan.installment_amount));
                                      setCollectTrxId('');
                                      setCollectNotes('');
                                    }}
                                    className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-md"
                                  >
                                    + কিস্তি আদায়
                                  </button>
                                )}
                                {isAdminAccess && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setEditingLoan(
                                          editingLoan?.id === loan.id
                                            ? null
                                            : {
                                                id: loan.id,
                                                principalAmount: String(loan.principal_amount),
                                                interestRate: String(loan.interest_rate),
                                                totalInstallments: String(loan.total_installments),
                                                frequency: loan.frequency,
                                                purpose: loan.purpose || '',
                                                notes: loan.notes || '',
                                                nextDueDate: (loan.next_due_date || '').slice(0, 10),
                                                status: loan.status,
                                              }
                                        )
                                      }
                                      className="p-1.5 text-slate-500 hover:text-[#0B5D38] bg-slate-100 rounded-md"
                                      title="ঋণ সংশোধন করুন"
                                    >
                                      <Edit3 className="w-3.5 h-3.5" />
                                    </button>
                                    {confirmDeleteLoanId === loan.id ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteLoan(loan.id)}
                                          className="px-2 py-1 text-[11px] font-semibold bg-red-600 text-white rounded"
                                        >
                                          নিশ্চিত মুছুন?
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteLoanId(null)}
                                          className="px-2 py-1 text-[11px] bg-slate-200 text-slate-700 rounded"
                                        >
                                          না
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteLoanId(loan.id)}
                                        className="p-1.5 text-slate-400 hover:text-red-600 bg-slate-100 rounded-md"
                                        title="ভুল ঋণ এন্ট্রি মুছুন"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Inline Loan Mistake-Correction Form */}
                            {editingLoan?.id === loan.id && (
                              <form
                                onSubmit={handleSaveLoanEdit}
                                className="p-3 bg-slate-50 border border-slate-300 rounded-lg space-y-2.5 text-xs"
                              >
                                <div className="font-bold text-slate-800">ঋণ সংশোধন — {loan.loan_code}</div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                  <div>
                                    <label className="block text-[11px] text-slate-600 mb-0.5">আসল টাকা (৳)</label>
                                    <input
                                      type="number"
                                      required
                                      value={editingLoan.principalAmount}
                                      onChange={(e) => setEditingLoan({ ...editingLoan, principalAmount: e.target.value })}
                                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-600 mb-0.5">সার্ভিস চার্জ (%)</label>
                                    <input
                                      type="number"
                                      required
                                      value={editingLoan.interestRate}
                                      onChange={(e) => setEditingLoan({ ...editingLoan, interestRate: e.target.value })}
                                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-600 mb-0.5">মোট কিস্তি</label>
                                    <input
                                      type="number"
                                      required
                                      min={1}
                                      value={editingLoan.totalInstallments}
                                      onChange={(e) => setEditingLoan({ ...editingLoan, totalInstallments: e.target.value })}
                                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded font-mono"
                                    />
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-600 mb-0.5">কিস্তির ধরন</label>
                                    <select
                                      value={editingLoan.frequency}
                                      onChange={(e) =>
                                        setEditingLoan({
                                          ...editingLoan,
                                          frequency: e.target.value as 'weekly' | 'monthly' | 'daily',
                                        })
                                      }
                                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded"
                                    >
                                      <option value="monthly">মাসিক</option>
                                      <option value="weekly">সাপ্তাহিক</option>
                                      <option value="daily">দৈনিক</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-600 mb-0.5">অবস্থা</label>
                                    <select
                                      value={editingLoan.status}
                                      onChange={(e) =>
                                        setEditingLoan({
                                          ...editingLoan,
                                          status: e.target.value as 'active' | 'closed' | 'overdue',
                                        })
                                      }
                                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded"
                                    >
                                      <option value="active">চলমান</option>
                                      <option value="overdue">বকেয়া / বিলম্বিত</option>
                                      <option value="closed">পরিশোধিত</option>
                                    </select>
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-slate-600 mb-0.5">পরবর্তী তারিখ</label>
                                    <input
                                      type="date"
                                      value={editingLoan.nextDueDate}
                                      onChange={(e) => setEditingLoan({ ...editingLoan, nextDueDate: e.target.value })}
                                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded font-mono"
                                    />
                                  </div>
                                  <div className="col-span-2">
                                    <label className="block text-[11px] text-slate-600 mb-0.5">মন্তব্য</label>
                                    <input
                                      type="text"
                                      value={editingLoan.notes}
                                      onChange={(e) => setEditingLoan({ ...editingLoan, notes: e.target.value })}
                                      className="w-full px-2 py-1.5 bg-white border border-slate-300 rounded"
                                    />
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="submit"
                                    className="px-3 py-1.5 bg-[#0B5D38] text-white font-semibold rounded"
                                  >
                                    সংশোধন সংরক্ষণ করুন
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingLoan(null)}
                                    className="px-3 py-1.5 bg-slate-200 text-slate-700 rounded"
                                  >
                                    বাতিল
                                  </button>
                                </div>
                              </form>
                            )}

                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                loan.status === 'closed' ? 'bg-[#0B5D38]' : 'bg-[#F58220]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono tabular-nums">
                            <div>
                              <span className="text-slate-500 block text-[10px]">আসল</span>
                              <span className="font-semibold text-slate-800">{formatBDT(loan.principal_amount)}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block text-[10px]">মোট প্রদেয়</span>
                              <span className="font-semibold text-slate-900">{formatBDT(loan.total_payable)}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block text-[10px]">আদায় ({toBanglaDigits(loan.paid_installments)}/{toBanglaDigits(loan.total_installments)})</span>
                              <span className="font-bold text-[#0B5D38]">{formatBDT(loan.paid_amount)}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block text-[10px]">বকেয়া</span>
                              <span className="font-bold text-orange-700">{formatBDT(loanDue)}</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block text-[10px]">পরবর্তী কিস্তি</span>
                              <span className="font-semibold text-slate-700">
                                {loan.status === 'closed' ? 'সমাপ্ত' : formatBanglaDate(loan.next_due_date)}
                              </span>
                            </div>
                          </div>

                          {loan.notes && (
                            <div className="text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                              মন্তব্য: {loan.notes}
                            </div>
                          )}

                          {mismatch !== 0 && (
                            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900">
                              <div className="flex items-center gap-1.5">
                                <AlertTriangle className="w-4 h-4 shrink-0 text-amber-700" />
                                <span>
                                  হিসাব পার্থক্য: কার্ডের পরিশোধ <strong>{formatBDT(loan.paid_amount)}</strong> বনাম কিস্তি রসিদ যোগফল{' '}
                                  <strong>{formatBDT(instSum)}</strong> (পার্থক্য {formatBDT(Math.abs(mismatch))})।
                                </span>
                              </div>
                              {isAdminAccess && (
                                <button
                                  type="button"
                                  onClick={() => handleSyncLoanPaid(loan.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-amber-700 text-white rounded hover:bg-amber-800"
                                >
                                  <RefreshCw className="w-3 h-3" />
                                  রসিদের সাথে সমন্বয় করুন
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Loan-Filtered Installment Breakdown with Edit / Reverse */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-900">
                      কিস্তি আদায় রেকর্ড ({toBanglaDigits(filteredInsts.length)}টি)
                    </h4>
                    {memberLoans.length > 1 && (
                      <div className="flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => setProfileLoanFilter('all')}
                          className={`px-2.5 py-1 text-[11px] font-semibold rounded border ${
                            profileLoanFilter === 'all'
                              ? 'bg-[#0B5D38] text-white border-[#0B5D38]'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          সকল ঋণ
                        </button>
                        {memberLoans.map((l) => (
                          <button
                            key={l.id}
                            type="button"
                            onClick={() => setProfileLoanFilter(l.id)}
                            className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded border ${
                              profileLoanFilter === l.id
                                ? 'bg-[#0B5D38] text-white border-[#0B5D38]'
                                : 'bg-slate-50 text-slate-600 border-slate-200'
                            }`}
                          >
                            {l.loan_code}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">কিস্তি</th>
                          <th className="px-3 py-2">তারিখ</th>
                          <th className="px-3 py-2">মাধ্যম / রসিদ</th>
                          <th className="px-3 py-2 text-right">টাকা</th>
                          <th className="px-3 py-2 text-right">কার্যক্রম</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredInsts.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                              কোনো কিস্তি আদায় রেকর্ড পাওয়া যায়নি।
                            </td>
                          </tr>
                        ) : (
                          filteredInsts.map((ins) => {
                            const matchedLoan = memberLoans.find((l) => l.id === ins.loan_id);
                            const isEditingIns = editingInstallment?.id === ins.id;
                            return (
                              <tr key={ins.id} className="hover:bg-slate-50">
                                <td className="px-3 py-1.5 font-mono">
                                  {matchedLoan ? `${matchedLoan.loan_code} · ` : ''}
                                  {toBanglaDigits(ins.installment_no)} নং
                                </td>
                                <td className="px-3 py-1.5">
                                  {isEditingIns ? (
                                    <input
                                      type="date"
                                      value={editingInstallment.paidAt}
                                      onChange={(e) =>
                                        setEditingInstallment({ ...editingInstallment, paidAt: e.target.value })
                                      }
                                      className="px-2 py-1 bg-white border border-slate-300 rounded font-mono text-[11px]"
                                    />
                                  ) : (
                                    formatBanglaDate(ins.paid_at)
                                  )}
                                </td>
                                <td className="px-3 py-1.5 font-mono text-slate-500">
                                  {isEditingIns ? (
                                    <div className="flex flex-col gap-1">
                                      <select
                                        value={editingInstallment.paymentMethod}
                                        onChange={(e) =>
                                          setEditingInstallment({
                                            ...editingInstallment,
                                            paymentMethod: e.target.value as typeof editingInstallment.paymentMethod,
                                          })
                                        }
                                        className="px-2 py-1 bg-white border border-slate-300 rounded text-[11px] font-sans"
                                      >
                                        <option value="cash">নগদ</option>
                                        <option value="bkash">বিকাশ</option>
                                        <option value="nagad">নগদ (Nagad)</option>
                                        <option value="rocket">রকেট</option>
                                        <option value="bank">ব্যাংক</option>
                                        <option value="bangla_qr">বাংলা QR</option>
                                      </select>
                                      <input
                                        type="text"
                                        placeholder="মন্তব্য"
                                        value={editingInstallment.notes}
                                        onChange={(e) =>
                                          setEditingInstallment({ ...editingInstallment, notes: e.target.value })
                                        }
                                        className="px-2 py-1 bg-white border border-slate-300 rounded text-[11px] font-sans"
                                      />
                                    </div>
                                  ) : (
                                    <span>
                                      {ins.receipt_no} · {ins.payment_method.toUpperCase()}
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums font-semibold text-[#0B5D38]">
                                  {isEditingIns ? (
                                    <input
                                      type="number"
                                      min={1}
                                      value={editingInstallment.amount}
                                      onChange={(e) =>
                                        setEditingInstallment({ ...editingInstallment, amount: e.target.value })
                                      }
                                      className="w-24 px-2 py-1 bg-white border border-slate-300 rounded text-right font-mono text-[11px]"
                                    />
                                  ) : (
                                    formatBDT(ins.amount)
                                  )}
                                </td>
                                <td className="px-3 py-1.5 text-right whitespace-nowrap">
                                  {isEditingIns ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={handleSaveInstallmentEdit}
                                        className="px-2 py-1 bg-[#0B5D38] text-white rounded text-[11px] font-semibold"
                                      >
                                        সংরক্ষণ
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingInstallment(null)}
                                        className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px]"
                                      >
                                        বাতিল
                                      </button>
                                    </div>
                                  ) : confirmDeleteInstallmentId === ins.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteInstallment(ins.id)}
                                        className="px-2 py-1 bg-red-600 text-white rounded text-[11px] font-semibold"
                                      >
                                        রিভার্স?
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteInstallmentId(null)}
                                        className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px]"
                                      >
                                        না
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPrintData({
                                            member: detailMember,
                                            loan: matchedLoan || primaryLoan,
                                            allLoans: memberLoans,
                                            installment: ins,
                                            allInstallments: allInsts,
                                          })
                                        }
                                        className="p-1 text-slate-500 hover:text-[#0B5D38]"
                                        title="এই কিস্তির রসিদ প্রিন্ট"
                                      >
                                        <Printer className="w-3.5 h-3.5" />
                                      </button>
                                      {isAdminAccess && (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingInstallment({
                                                id: ins.id,
                                                amount: String(ins.amount),
                                                paymentMethod: ins.payment_method,
                                                paidAt: (ins.paid_at || '').slice(0, 10),
                                                notes: ins.notes || '',
                                              })
                                            }
                                            className="p-1 text-slate-500 hover:text-[#0B5D38]"
                                            title="ভুল কিস্তি সংশোধন করুন"
                                          >
                                            <Edit3 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteInstallmentId(ins.id)}
                                            className="p-1 text-slate-400 hover:text-red-600"
                                            title="কিস্তি বাতিল/রিভার্স করুন"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Founder Monthly Savings Add / Edit Modal */}
      {founderSavingModal && (
        <div className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between shrink-0">
              <h3 className="text-base font-bold text-slate-900">
                {founderSavingModal.id ? 'মাসিক সঞ্চয় সংশোধন' : 'নতুন মাসের উদ্যোক্তা সঞ্চয় জমা'}
              </h3>
              <button type="button" onClick={() => setFounderSavingModal(null)} className="p-1 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveFounderSaving} className="p-5 space-y-3 text-xs overflow-y-auto">
              <div>
                <label className="block text-slate-600 mb-1">মাসের নাম *</label>
                <input
                  type="text"
                  required
                  value={founderSavingModal.month}
                  onChange={(e) => setFounderSavingModal({ ...founderSavingModal, month: e.target.value })}
                  placeholder="যেমন: ডিসেম্বর ২০২৬ অথবা Dec-26"
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 mb-1">ফয়সাল (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={founderSavingModal.faysal}
                    onChange={(e) => setFounderSavingModal({ ...founderSavingModal, faysal: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">নোমান (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={founderSavingModal.noman}
                    onChange={(e) => setFounderSavingModal({ ...founderSavingModal, noman: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">তাজুল (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={founderSavingModal.tajul}
                    onChange={(e) => setFounderSavingModal({ ...founderSavingModal, tajul: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 mb-1">ইকবাল (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={founderSavingModal.ikbal}
                    onChange={(e) => setFounderSavingModal({ ...founderSavingModal, ikbal: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-slate-600 mb-1">মিকাইল (৳)</label>
                  <input
                    type="number"
                    min={0}
                    value={founderSavingModal.mikail}
                    onChange={(e) => setFounderSavingModal({ ...founderSavingModal, mikail: e.target.value })}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={savingFounderRow}
                className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg disabled:opacity-60"
              >
                {savingFounderRow ? 'সংরক্ষণ হচ্ছে...' : 'সঞ্চয় হিসাব সংরক্ষণ করুন'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Clickable Investor Profile, Monthly Savings Breakdown & Transaction History Modal */}
      {detailInvestor && (() => {
        const txs = detailInvestor.transactions || [];
        const netProfit = Math.max(0, detailInvestor.total_profit_earned - detailInvestor.profit_withdrawn);
        const founderKeyMap: Record<string, keyof FounderSavingRow> = {
          faysal: 'faysal',
          noman: 'noman',
          tajul: 'tajul',
          ikbal: 'ikbal',
          mikail: 'mikail',
        };
        const normalizedUsername = detailInvestor.username.toLowerCase().replace(/_founder$/, '');
        const founderCol = founderKeyMap[normalizedUsername];
        const monthlyRows = founderCol && otherLedger ? otherLedger.founderMonthlySavings : [];

        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
            <div
              id={!printData && activeTab !== 'reports' ? 'print-surface' : undefined}
              className="print-a4 bg-white rounded-2xl border border-slate-200 w-full max-w-3xl overflow-hidden shadow-2xl max-h-[92vh] flex flex-col"
            >
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-start justify-between gap-3 shrink-0">
                <div className="flex items-start gap-3.5">
                  <div className="relative shrink-0">
                    <AvatarImg src={detailInvestor.photo_url} name={detailInvestor.full_name} sizeClass="w-16 h-16" />
                    {isAdminAccess && (
                      <label
                        title="বিনিয়োগকারীর ছবি পরিবর্তন করুন"
                        className="no-print absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#0B5D38] text-white flex items-center justify-center border-2 border-white shadow-xs cursor-pointer hover:bg-[#074227]"
                      >
                        <Camera className="w-3 h-3" />
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => handleQuickInvestorPhotoUpload(detailInvestor.id, e.target.files?.[0])}
                        />
                      </label>
                    )}
                  </div>
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {detailInvestor.investor_code} · @{detailInvestor.username} ·{' '}
                      <strong className="text-[#0B5D38]">{toBanglaDigits(detailInvestor.share_percent)}% শেয়ার</strong>
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mt-0.5">{detailInvestor.full_name}</h3>
                    <div className="text-xs text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5 mt-0.5">
                      {detailInvestor.father_name && <span>পিতা: {detailInvestor.father_name}</span>}
                      {detailInvestor.nid && <span className="font-mono">NID: {toBanglaDigits(detailInvestor.nid)}</span>}
                      <span>মোবাইল: {detailInvestor.phone ? toBanglaDigits(detailInvestor.phone) : 'যুক্ত হয়নি'}</span>
                      <span>ইমেইল: {detailInvestor.email || 'যুক্ত হয়নি'}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <SurjodoyAutoSeal refCode={detailInvestor.investor_code} size="sm" />
                  <div className="no-print flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      বিবরণী প্রিন্ট
                    </button>
                    {isAdminAccess && (
                      <>
                        <button
                          type="button"
                          onClick={() => openEditInvestor(detailInvestor)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          এডিট
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResetInvestorCreds(detailInvestor)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100"
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          পাসওয়ার্ড
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailInvestor(null)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="p-5 overflow-y-auto space-y-5 text-xs">
                {invActionMsg && (
                  <div className="no-print p-2.5 bg-emerald-50 border border-emerald-200 text-[#0B5D38] font-semibold rounded-lg">
                    {invActionMsg}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="text-[11px] text-slate-500">প্রাথমিক মূলধন</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatBDT(detailInvestor.initial_capital || 0)}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="text-[11px] text-slate-500">মাসিক সঞ্চয় জমা</div>
                    <div className="text-base font-bold font-mono tabular-nums text-[#0B5D38] mt-1">
                      {formatBDT(detailInvestor.monthly_savings || 0)}
                    </div>
                  </div>
                  <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl">
                    <div className="text-[11px] text-emerald-800">মোট পুঁজি</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900 mt-1">
                      {formatBDT(detailInvestor.invested_amount)}
                    </div>
                  </div>
                  <div className="p-3 bg-orange-50/70 border border-orange-200 rounded-xl">
                    <div className="text-[11px] text-orange-800">নিট প্রাপ্য মুনাফা</div>
                    <div className="text-base font-bold font-mono tabular-nums text-[#F58220] mt-1">
                      {formatBDT(netProfit)}
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-bold text-slate-900">
                      মূলধন, সঞ্চয় ও লভ্যাংশ লেনদেনের ইতিহাস ({toBanglaDigits(txs.length)}টি)
                    </h4>
                    {isAdminAccess && (
                      <button
                        type="button"
                        onClick={() => {
                          setModalError('');
                          setInvTxForm({ txType: 'savings', amount: '2000', note: 'মাসিক সঞ্চয় জমা' });
                          setInvTxTarget(detailInvestor);
                        }}
                        className="no-print inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        পূর্ণ ফর্মে এন্ট্রি
                      </button>
                    )}
                  </div>

                  {isAdminAccess && (
                    <form
                      onSubmit={handleInlineInvestorTx}
                      className="no-print p-3 bg-emerald-50/70 border border-emerald-200 rounded-xl grid grid-cols-1 sm:grid-cols-12 gap-2 items-end"
                    >
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-emerald-950 mb-1">
                          দ্রুত সঞ্চয় / লেনদেন
                        </label>
                        <select
                          value={inlineInvTx.txType}
                          onChange={(e) =>
                            setInlineInvTx({
                              ...inlineInvTx,
                              txType: e.target.value as typeof inlineInvTx.txType,
                            })
                          }
                          className="w-full px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs"
                        >
                          <option value="savings">মাসিক সঞ্চয় জমা</option>
                          <option value="deposit">নতুন মূলধন জমা</option>
                          <option value="profit">লভ্যাংশ বণ্টন</option>
                          <option value="withdrawal">লভ্যাংশ উত্তোলন</option>
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-semibold text-emerald-950 mb-1">পরিমাণ (৳)</label>
                        <input
                          type="number"
                          required
                          min={1}
                          value={inlineInvTx.amount}
                          onChange={(e) => setInlineInvTx({ ...inlineInvTx, amount: e.target.value })}
                          className="w-full px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg font-mono text-xs"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <label className="block text-[11px] font-semibold text-emerald-950 mb-1">বিবরণ / মাস</label>
                        <input
                          type="text"
                          value={inlineInvTx.note}
                          onChange={(e) => setInlineInvTx({ ...inlineInvTx, note: e.target.value })}
                          placeholder="যেমন: ডিসেম্বর ২০২৬ সঞ্চয়"
                          className="w-full px-2.5 py-1.5 bg-white border border-emerald-300 rounded-lg text-xs"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <button
                          type="submit"
                          disabled={submittingAction}
                          className="w-full py-1.5 px-3 bg-[#0B5D38] hover:bg-[#074227] text-white font-semibold rounded-lg text-xs whitespace-nowrap disabled:opacity-60"
                        >
                          {submittingAction ? 'জমা...' : '+ জমা করুন'}
                        </button>
                      </div>
                    </form>
                  )}

                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-3 py-2">তারিখ</th>
                          <th className="px-3 py-2">ধরন</th>
                          <th className="px-3 py-2">বিবরণ</th>
                          <th className="px-3 py-2 text-right">পরিমাণ</th>
                          {isAdminAccess && <th className="no-print px-3 py-2 text-right">সংশোধন</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {txs.length === 0 ? (
                          <tr>
                            <td colSpan={isAdminAccess ? 5 : 4} className="px-3 py-4 text-center text-slate-400">
                              কোনো লেনদেন রেকর্ড পাওয়া যায়নি।
                            </td>
                          </tr>
                        ) : (
                          txs.map((tx) => {
                            const isEd = editingInvTx?.id === tx.id;
                            return (
                              <tr key={tx.id} className="hover:bg-slate-50">
                                <td className="px-3 py-2">
                                  {isEd ? (
                                    <input
                                      type="date"
                                      value={editingInvTx.txDate}
                                      onChange={(e) => setEditingInvTx({ ...editingInvTx, txDate: e.target.value })}
                                      className="px-2 py-1 bg-white border border-slate-300 rounded font-mono text-[11px]"
                                    />
                                  ) : (
                                    formatBanglaDate(tx.tx_date)
                                  )}
                                </td>
                                <td className="px-3 py-2 font-semibold">
                                  {isEd ? (
                                    <select
                                      value={editingInvTx.txType}
                                      onChange={(e) =>
                                        setEditingInvTx({
                                          ...editingInvTx,
                                          txType: e.target.value as typeof editingInvTx.txType,
                                        })
                                      }
                                      className="px-2 py-1 bg-white border border-slate-300 rounded text-[11px]"
                                    >
                                      <option value="savings">মাসিক সঞ্চয় জমা</option>
                                      <option value="deposit">মূলধন জমা</option>
                                      <option value="profit">লভ্যাংশ বণ্টন</option>
                                      <option value="withdrawal">লভ্যাংশ উত্তোলন</option>
                                    </select>
                                  ) : tx.tx_type === 'savings' ? (
                                    'মাসিক সঞ্চয় জমা'
                                  ) : tx.tx_type === 'deposit' ? (
                                    'মূলধন জমা'
                                  ) : tx.tx_type === 'profit' ? (
                                    'লভ্যাংশ বণ্টন'
                                  ) : (
                                    'লভ্যাংশ উত্তোলন'
                                  )}
                                </td>
                                <td className="px-3 py-2 text-slate-600">
                                  {isEd ? (
                                    <input
                                      type="text"
                                      value={editingInvTx.note}
                                      onChange={(e) => setEditingInvTx({ ...editingInvTx, note: e.target.value })}
                                      className="w-full px-2 py-1 bg-white border border-slate-300 rounded text-[11px]"
                                    />
                                  ) : (
                                    tx.note || '—'
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums font-bold text-slate-900">
                                  {isEd ? (
                                    <input
                                      type="number"
                                      min={1}
                                      value={editingInvTx.amount}
                                      onChange={(e) => setEditingInvTx({ ...editingInvTx, amount: e.target.value })}
                                      className="w-24 px-2 py-1 bg-white border border-slate-300 rounded text-right font-mono text-[11px]"
                                    />
                                  ) : (
                                    formatBDT(tx.amount)
                                  )}
                                </td>
                                {isAdminAccess && (
                                  <td className="no-print px-3 py-2 text-right whitespace-nowrap">
                                    {isEd ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={handleSaveInvTxEdit}
                                          className="px-2 py-1 bg-[#0B5D38] text-white rounded text-[11px] font-semibold"
                                        >
                                          সংরক্ষণ
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingInvTx(null)}
                                          className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px]"
                                        >
                                          বাতিল
                                        </button>
                                      </div>
                                    ) : confirmDeleteInvTxId === tx.id ? (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() => handleDeleteInvTx(tx.id)}
                                          className="px-2 py-1 bg-red-600 text-white rounded text-[11px] font-semibold"
                                        >
                                          নিশ্চিত?
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteInvTxId(null)}
                                          className="px-2 py-1 bg-slate-200 text-slate-700 rounded text-[11px]"
                                        >
                                          না
                                        </button>
                                      </div>
                                    ) : (
                                      <div className="inline-flex items-center gap-1">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setEditingInvTx({
                                              id: tx.id,
                                              txType: tx.tx_type,
                                              amount: String(tx.amount),
                                              note: tx.note || '',
                                              txDate: (tx.tx_date || '').slice(0, 10),
                                            })
                                          }
                                          className="p-1 text-slate-500 hover:text-[#0B5D38]"
                                          title="সংশোধন করুন"
                                        >
                                          <Edit3 className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteInvTxId(tx.id)}
                                          className="p-1 text-slate-400 hover:text-red-600"
                                          title="ভুল লেনদেন বাতিল করুন"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                )}
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {monthlyRows.length > 0 && founderCol && (
                  <div className="space-y-2">
                    <h4 className="font-bold text-slate-900">
                      মাসভিত্তিক সঞ্চয় বিবরণী ({toBanglaDigits(monthlyRows.length)} মাস)
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {monthlyRows.map((row) => (
                        <div
                          key={row.id || row.month}
                          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between"
                        >
                          <span className="text-slate-600">{row.month}</span>
                          <span className="font-mono tabular-nums font-bold text-[#0B5D38]">
                            {formatBDT(Number(row[founderCol] || 0))}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
                  <span>সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প · বন্দর, নারায়ণগঞ্জ-১৪০০</span>
                  <span>যাচাইকৃত উদ্যোক্তা ও বিনিয়োগকারী প্রোফাইল</span>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {printData && <PrintModal data={printData} onClose={() => setPrintData(null)} allowSealToggle />}
    </div>
  );
}
