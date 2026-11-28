import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  CreditCard,
  FileText,
  LogIn,
  Printer,
  Search,
  Share2,
  UserPlus,
  X,
} from 'lucide-react';
import { formatBDT, formatBanglaDate, toBanglaDigits } from '../lib/bijoy';
import { AuthUser, InstallmentRecord, LoanRecord, MemberRecord, PaymentRequestRecord } from '../types';
import { AvatarImg } from './AvatarImg';
import { PrintModal, PrintableReceiptData } from './PrintModal';

interface PublicSummary {
  memberCount: number;
  totalDisbursed: number;
  totalCollected: number;
  totalOutstanding: number;
  totalLoans: number;
  investorCapital: number;
}

interface TrackResult {
  member: MemberRecord;
  loans: LoanRecord[];
  installments: InstallmentRecord[];
  pendingRequests: PaymentRequestRecord[];
}

interface PublicPortalProps {
  authUser: AuthUser | null;
  authToken: string | null;
  initialTrackQuery?: string;
  onAuthSuccess: (token: string, user: AuthUser) => void;
  onLogout: () => void;
  onNavigateAdmin: () => void;
  onNavigateInvestor: () => void;
}

export function PublicPortal({
  authUser,
  authToken,
  initialTrackQuery = '',
  onAuthSuccess,
  onLogout,
  onNavigateAdmin,
  onNavigateInvestor,
}: PublicPortalProps) {
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [searchQuery, setSearchQuery] = useState(initialTrackQuery);
  const [trackData, setTrackData] = useState<TrackResult | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Payment Gateway Modal
  const [payLoan, setPayLoan] = useState<LoanRecord | null>(null);
  const [payMethod, setPayMethod] = useState<'bkash' | 'nagad' | 'rocket' | 'bank'>('bkash');
  const [payAmount, setPayAmount] = useState('');
  const [paySenderPhone, setPaySenderPhone] = useState('');
  const [payTrxId, setPayTrxId] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [paySuccessMsg, setPaySuccessMsg] = useState('');
  const [payError, setPayError] = useState('');

  // Member Auth Modal (Login / Register)
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regOccupation, setRegOccupation] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Authenticated Member Dashboard Data
  const [memberDash, setMemberDash] = useState<TrackResult | null>(null);
  const [profilePhotoInput, setProfilePhotoInput] = useState('');
  const [profileEmailInput, setProfileEmailInput] = useState('');
  const [profileSavedMsg, setProfileSavedMsg] = useState('');

  // Print Modal
  const [printData, setPrintData] = useState<PrintableReceiptData | null>(null);

  useEffect(() => {
    fetch('/api/public/summary')
      .then((r) => r.json())
      .then((data) => setSummary(data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (initialTrackQuery) {
      handleTrackSearch(initialTrackQuery);
    }
  }, [initialTrackQuery]);

  useEffect(() => {
    if (authToken && authUser?.role === 'member') {
      fetch('/api/member/dashboard', {
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => r.json())
        .then((data) => {
          if (data.member) {
            setMemberDash({
              member: data.member,
              loans: data.loans || [],
              installments: data.installments || [],
              pendingRequests: data.paymentRequests || [],
            });
            setProfilePhotoInput(data.member.photo_url || '');
            setProfileEmailInput(data.member.email || '');
          }
        })
        .catch(() => {});
    } else {
      setMemberDash(null);
    }
  }, [authToken, authUser]);

  const handleTrackSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? searchQuery).trim();
    if (!q) {
      setTrackError('অনুগ্রহ করে সদস্য নম্বর (যেমন SRJ-1001) অথবা মোবাইল নম্বর লিখুন।');
      return;
    }
    setTrackLoading(true);
    setTrackError('');
    try {
      const res = await fetch(`/api/public/track?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) {
        setTrackError(data.error || 'তথ্য পাওয়া যায়নি।');
        setTrackData(null);
      } else {
        setTrackData(data);
        setPaySenderPhone(data.member.phone || '');
      }
    } catch {
      setTrackError('সার্ভারের সাথে সংযোগ করতে সমস্যা হয়েছে।');
    } finally {
      setTrackLoading(false);
    }
  };

  const handleCopyTrackLink = (memberNo: string) => {
    const url = `${window.location.origin}/?track=${encodeURIComponent(memberNo)}`;
    navigator.clipboard.writeText(url).then(() => {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    });
  };

  const openPaymentModal = (loan: LoanRecord, defaultPhone: string) => {
    setPayLoan(loan);
    setPayAmount(String(loan.installment_amount));
    setPaySenderPhone(defaultPhone);
    setPayTrxId('');
    setPayNotes('');
    setPayError('');
    setPaySuccessMsg('');
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const activeData = memberDash || trackData;
    if (!payLoan || !activeData) return;

    setPaySubmitting(true);
    setPayError('');
    try {
      const res = await fetch('/api/public/payment-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberId: activeData.member.id,
          loanId: payLoan.id,
          amount: Number(payAmount),
          method: payMethod,
          senderPhone: paySenderPhone,
          trxId: payTrxId,
          notes: payNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPayError(data.error || 'পেমেন্ট জমা দেওয়া যায়নি।');
      } else {
        setPaySuccessMsg(data.message);
        if (trackData) handleTrackSearch(trackData.member.member_no);
      }
    } catch {
      setPayError('নেটওয়ার্ক ত্রুটি ঘটেছে।');
    } finally {
      setPaySubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: loginId, password: loginPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'লগইন ব্যর্থ হয়েছে।');
      } else {
        onAuthSuccess(data.token, data.user);
        setAuthModalOpen(false);
        if (['superadmin', 'admin', 'staff', 'viewer'].includes(data.user.role)) {
          onNavigateAdmin();
        } else if (data.user.role === 'investor') {
          onNavigateInvestor();
        }
      }
    } catch {
      setAuthError('সার্ভারের সাথে সংযোগ ব্যর্থ।');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/register-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: regName,
          phone: regPhone,
          email: regEmail,
          address: regAddress,
          occupation: regOccupation,
          password: regPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'নিবন্ধন সম্পন্ন হয়নি।');
      } else {
        onAuthSuccess(data.token, data.user);
        setAuthModalOpen(false);
      }
    } catch {
      setAuthError('সার্ভারের সাথে সংযোগ ব্যর্থ।');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authToken) return;
    const res = await fetch('/api/member/profile', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ email: profileEmailInput, photoUrl: profilePhotoInput }),
    });
    if (res.ok) {
      setProfileSavedMsg('প্রোফাইল সফলভাবে হালনাগাদ হয়েছে।');
      setTimeout(() => setProfileSavedMsg(''), 3000);
    }
  };

  const handlePhotoUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfilePhotoInput(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const activeLedger = memberDash || trackData;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setTrackData(null);
            }}
            className="flex items-center gap-2.5 text-lg font-bold text-[#0B5D38] whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/app-icon-favicon_77865b28.svg"
              alt="সূর্যোদয়"
              className="w-8 h-8 rounded-lg object-contain"
            />
            <span>সূর্যোদয় ক্ষুদ্রঋণ</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#lookup"
              className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0"
            >
              কিস্তি যাচাই
            </a>
            <a
              href="#how-it-works"
              className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0"
            >
              সেবাসমূহ
            </a>
            <button
              type="button"
              onClick={() => {
                setAuthTab('register');
                setAuthModalOpen(true);
              }}
              className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0"
            >
              সদস্য নিবন্ধন
            </button>
            <button
              type="button"
              onClick={onNavigateAdmin}
              className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0"
            >
              এডমিন প্যানেল
            </button>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {authUser ? (
              <div className="flex items-center gap-2">
                {['superadmin', 'admin', 'staff', 'viewer'].includes(authUser.role) && (
                  <button
                    type="button"
                    onClick={onNavigateAdmin}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    এডমিন ড্যাশবোর্ড
                  </button>
                )}
                {authUser.role === 'investor' && (
                  <button
                    type="button"
                    onClick={onNavigateInvestor}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    বিনিয়োগ পোর্টাল
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  লগআউট
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                গ্রাহক / স্টাফ লগইন
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero & Instant Member Lookup */}
        <section id="lookup" className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              {/* Left Hero Copy + Search */}
              <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
                <div className="flex items-center gap-4">
                  <img
                    src="/assets/aistudio/logo-horizontal-color_0a22b5ab.svg"
                    alt="সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প"
                    className="h-14 sm:h-16 object-contain"
                  />
                </div>

                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#F58220]">
                    <span>নতুন দিনের স্বপ্ন, আপনার পাশে আমরা</span>
                    <span className="text-slate-300">|</span>
                    <span className="text-slate-500 font-normal">স্থাপিত: জানুয়ারি ২০২৫ · ঐক্যের পথে বন্ধুর সাথে বদলে যাব বদলে দিতে...</span>
                  </div>
                  <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-snug max-w-2xl">
                    স্বচ্ছ কিস্তি হিসাব, তাৎক্ষণিক রসিদ ও অনলাইন পেমেন্ট সুবিধা
                  </h1>
                  <p className="text-base text-slate-600 max-w-xl leading-relaxed">
                    আপনার মোবাইল নম্বর, সদস্য নং (<span className="font-mono font-medium text-slate-800">SRJ-001</span>) অথবা ঋণ আইডি (<span className="font-mono font-medium text-slate-800">J1/25</span>) দিয়ে চলমান ঋণ, পরিশোধিত কিস্তি ও বকেয়া অবস্থা মুহূর্তেই যাচাই করুন।
                  </p>
                </div>

                {/* Search Form */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleTrackSearch();
                  }}
                  className="flex flex-col sm:flex-row gap-2.5 max-w-xl"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ঋণ আইডি (J1/25), সদস্য নং (SRJ-001) বা মোবাইল (01972807001)"
                      className="w-full pl-10 pr-4 py-3 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0B5D38]/30 focus:border-[#0B5D38]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={trackLoading}
                    className="px-6 py-3 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {trackLoading ? 'খোঁজা হচ্ছে...' : 'হিসাব দেখুন'}
                  </button>
                </form>

                {/* Quick Sample Lookup Triggers */}
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>দ্রুত পরীক্ষা:</span>
                  {['J1/25', 'SRJ-001', '01972807001', 'Nov161/26'].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => {
                        setSearchQuery(sample);
                        handleTrackSearch(sample);
                      }}
                      className="font-mono text-slate-700 hover:text-[#0B5D38] underline underline-offset-2 px-1.5 py-0.5"
                    >
                      {sample}
                    </button>
                  ))}
                </div>

                {trackError && (
                  <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700 max-w-xl">
                    {trackError}
                  </div>
                )}
              </div>

              {/* Right Brand Visual Card */}
              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
                <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
                  <div>
                    <div className="text-xs font-medium text-slate-500">অনলাইন সেবা ও পেমেন্ট</div>
                    <h2 className="text-lg font-bold text-slate-900 mt-1">গ্রাহক স্ব-সেবা পোর্টাল</h2>
                  </div>
                  <img
                    src="/assets/aistudio/logo-stacked-color_0528feb4.svg"
                    alt="সূর্যোদয় লোগো"
                    className="h-14 object-contain shrink-0"
                  />
                </div>

                <div className="py-5 space-y-3.5 text-sm text-slate-700">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-4 h-4 text-[#0B5D38] mt-0.5 shrink-0" />
                    <span>মোবাইল নম্বর দিয়ে অনলাইনে নিবন্ধন এবং নিজের ছবিসহ পূর্ণাঙ্গ লেনদেন বিবরণী</span>
                  </div>
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-4 h-4 text-[#0B5D38] mt-0.5 shrink-0" />
                    <span>বিকাশ, নগদ, রকেট বা ব্যাংক ট্রান্সফারের মাধ্যমে ঘরে বসে কিস্তি পরিশোধ</span>
                  </div>
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-4 h-4 text-[#0B5D38] mt-0.5 shrink-0" />
                    <span>প্রতিটি কিস্তির পর থার্মাল / A4 রসিদ ও হোয়াটসঅ্যাপ ট্র্যাকিং লিংক</span>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('register');
                      setAuthModalOpen(true);
                    }}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    নতুন গ্রাহক নিবন্ধন
                  </button>
                  <button
                    type="button"
                    onClick={onNavigateAdmin}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    স্টাফ / এডমিন প্রবেশ (/admin)
                  </button>
                </div>
              </div>
            </div>

            {/* 4-Column KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-10 pt-8 border-t border-slate-200">
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">নিবন্ধিত সদস্য</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {summary ? toBanglaDigits(summary.memberCount) : '—'} জন
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">মোট ঋণ বিতরণ</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {summary ? formatBDT(summary.totalDisbursed) : '—'}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">মোট কিস্তি আদায়</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#0B5D38] mt-1">
                  {summary ? formatBDT(summary.totalCollected) : '—'}
                </div>
              </div>
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">সম্মিলিত মূলধন তহবিল</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#F58220] mt-1">
                  {summary ? formatBDT(summary.investorCapital) : '—'}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Active Member Tracking / Authenticated Member Dashboard */}
        {activeLedger && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              {/* Member Header */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-200">
                <div className="flex items-center gap-4">
                  <AvatarImg src={activeLedger.member.photo_url} name={activeLedger.member.name} sizeClass="w-16 h-16" />
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-semibold text-[#0B5D38]">{activeLedger.member.member_no}</span>
                      <span>·</span>
                      <span>মোবাইল: {toBanglaDigits(activeLedger.member.phone)}</span>
                      <span>·</span>
                      <span>যোগদান: {formatBanglaDate(activeLedger.member.joined_at)}</span>
                    </div>
                    <h2 className="text-xl font-bold text-slate-900 mt-0.5">{activeLedger.member.name}</h2>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {activeLedger.member.occupation || 'ব্যবসা'} — {activeLedger.member.address || 'ঢাকা'}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyTrackLink(activeLedger.member.member_no)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedLink ? 'লিংক কপি হয়েছে' : 'ট্র্যাকিং লিংক কপি'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPrintData({
                        member: activeLedger.member,
                        loan: activeLedger.loans[0],
                        allInstallments: activeLedger.installments,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    রসিদ / A4 স্টেটমেন্ট
                  </button>
                </div>
              </div>

              {/* Member Self-Profile Quick Update if logged in */}
              {memberDash && (
                <form
                  onSubmit={handleProfileSave}
                  className="p-4 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap items-end gap-3"
                >
                  <div className="flex-1 min-w-[180px]">
                    <label className="block text-xs text-slate-600 mb-1">ইমেইল ঠিকানা</label>
                    <input
                      type="email"
                      value={profileEmailInput}
                      onChange={(e) => setProfileEmailInput(e.target.value)}
                      placeholder="example@mail.com"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <label className="block text-xs text-slate-600 mb-1">প্রোফাইল ছবি আপলোড</label>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => handlePhotoUpload(e.target.files?.[0])}
                      className="w-full text-xs text-slate-600 file:mr-2 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:bg-slate-200 file:text-slate-800"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg"
                  >
                    তথ্য সংরক্ষণ
                  </button>
                  {profileSavedMsg && <span className="text-xs text-[#0B5D38] font-medium">{profileSavedMsg}</span>}
                </form>
              )}

              {/* Loans Cards */}
              {activeLedger.loans.length === 0 ? (
                <div className="p-6 text-center bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-600">
                  বর্তমানে কোনো সক্রিয় ঋণ অ্যাকাউন্ট নেই।
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {activeLedger.loans.map((loan) => {
                    const due = Math.max(0, loan.total_payable - loan.paid_amount);
                    const pct = Math.min(100, Math.round((loan.paid_installments / loan.total_installments) * 100));
                    return (
                      <div key={loan.id} className="p-5 border border-slate-200 rounded-xl bg-slate-50/70 space-y-4">
                        <div className="flex items-start justify-between gap-4">
                          <div>
                            <div className="text-xs text-slate-500 font-mono">
                              {loan.loan_code} · {loan.frequency === 'weekly' ? 'সাপ্তাহিক কিস্তি' : loan.frequency === 'monthly' ? 'মাসিক কিস্তি' : 'দৈনিক কিস্তি'}
                            </div>
                            <div className="text-base font-bold text-slate-900 mt-0.5">{loan.purpose || 'ক্ষুদ্রঋণ'}</div>
                          </div>
                          <span
                            className={`text-xs font-semibold ${
                              loan.status === 'closed'
                                ? 'text-sky-700'
                                : loan.status === 'overdue'
                                ? 'text-red-700'
                                : 'text-[#0B5D38]'
                            }`}
                          >
                            {loan.status === 'closed' ? 'পরিশোধিত' : loan.status === 'overdue' ? 'বকেয়া' : 'চলমান'}
                          </span>
                        </div>

                        {/* Progress Bar */}
                        <div>
                          <div className="flex justify-between text-xs mb-1.5">
                            <span className="text-slate-600">
                              পরিশোধিত কিস্তি:{' '}
                              <strong className="font-mono tabular-nums text-slate-900">
                                {toBanglaDigits(loan.paid_installments)} / {toBanglaDigits(loan.total_installments)}
                              </strong>
                            </span>
                            <span className="font-mono tabular-nums font-semibold text-[#0B5D38]">
                              {toBanglaDigits(pct)}%
                            </span>
                          </div>
                          <div className="h-2.5 w-full bg-slate-200 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#0B5D38] transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-3 pt-2 border-t border-slate-200 text-xs">
                          <div>
                            <div className="text-slate-500">মোট প্রদেয়</div>
                            <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                              {formatBDT(loan.total_payable)}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">জমা হয়েছে</div>
                            <div className="font-mono tabular-nums font-semibold text-[#0B5D38] mt-0.5">
                              {formatBDT(loan.paid_amount)}
                            </div>
                          </div>
                          <div>
                            <div className="text-slate-500">অবশিষ্ট বকেয়া</div>
                            <div className="font-mono tabular-nums font-semibold text-orange-700 mt-0.5">
                              {formatBDT(due)}
                            </div>
                          </div>
                        </div>

                        {loan.notes && (
                          <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-1.5">
                            মন্তব্য: {loan.notes}
                          </div>
                        )}

                        {loan.status !== 'closed' && (
                          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                            <div className="text-xs text-slate-600">
                              পরবর্তী কিস্তি: <span className="font-medium">{formatBanglaDate(loan.next_due_date)}</span> (
                              <span className="font-mono tabular-nums">{formatBDT(loan.installment_amount)}</span>)
                            </div>
                            <button
                              type="button"
                              onClick={() => openPaymentModal(loan, activeLedger.member.phone)}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg transition-colors whitespace-nowrap"
                            >
                              <CreditCard className="w-3.5 h-3.5" />
                              অনলাইনে কিস্তি দিন
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Installments History Table */}
              <div>
                <h3 className="text-base font-semibold text-slate-900 mb-3">কিস্তি পরিশোধের ইতিহাস</h3>
                {activeLedger.installments.length === 0 ? (
                  <p className="text-sm text-slate-500">এখনো কোনো কিস্তি জমা হয়নি।</p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded-lg">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">রসিদ নং</th>
                          <th className="px-4 py-2.5 font-semibold">তারিখ</th>
                          <th className="px-4 py-2.5 font-semibold">কিস্তি নং</th>
                          <th className="px-4 py-2.5 font-semibold">মাধ্যম / TrxID</th>
                          <th className="px-4 py-2.5 font-semibold text-right">টাকার পরিমাণ</th>
                          <th className="px-4 py-2.5 font-semibold text-right">রসিদ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {activeLedger.installments.map((ins) => (
                          <tr key={ins.id} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-mono text-slate-800">{ins.receipt_no}</td>
                            <td className="px-4 py-2.5 text-slate-600">{formatBanglaDate(ins.paid_at)}</td>
                            <td className="px-4 py-2.5 font-mono tabular-nums">{toBanglaDigits(ins.installment_no)} তম</td>
                            <td className="px-4 py-2.5 uppercase text-slate-600">
                              {ins.payment_method} {ins.trx_id ? `· ${ins.trx_id}` : ''}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0B5D38]">
                              {formatBDT(ins.amount)}
                            </td>
                            <td className="px-4 py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setPrintData({
                                    member: activeLedger.member,
                                    loan: activeLedger.loans.find((l) => l.id === ins.loan_id) || activeLedger.loans[0],
                                    installment: ins,
                                    allInstallments: activeLedger.installments,
                                  })
                                }
                                className="inline-flex items-center gap-1 text-[#0B5D38] hover:underline font-medium"
                              >
                                <Printer className="w-3.5 h-3.5" />
                                প্রিন্ট
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Pending Online Payment Requests */}
              {activeLedger.pendingRequests.length > 0 && (
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">অনলাইন পেমেন্ট অনুরোধসমূহ</h3>
                  <div className="space-y-2">
                    {activeLedger.pendingRequests.map((pr) => (
                      <div
                        key={pr.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                      >
                        <div>
                          <span className="font-mono font-semibold uppercase">{pr.method}</span> · TrxID:{' '}
                          <span className="font-mono">{pr.trx_id}</span> ·{' '}
                          <span className="font-mono tabular-nums font-semibold">{formatBDT(pr.amount)}</span>
                        </div>
                        <span
                          className={`font-semibold ${
                            pr.status === 'approved'
                              ? 'text-[#0B5D38]'
                              : pr.status === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {pr.status === 'approved'
                            ? 'অনুমোদিত'
                            : pr.status === 'rejected'
                            ? 'বাতিল'
                            : 'এডমিন অনুমোদনের অপেক্ষায়'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {/* Services Section */}
        <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 py-12">
          <div className="mb-8">
            <h2 className="text-2xl font-bold text-slate-900">কেন সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প?</h2>
            <p className="text-sm text-slate-600 mt-1">স্বচ্ছতা, দ্রুত কিস্তি ব্যবস্থাপনা ও নিরাপদ বিনিয়োগ</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2.5">
              <FileText className="w-6 h-6 text-[#0B5D38]" />
              <h3 className="text-base font-bold text-slate-900">ডিজিটাল কিস্তি ও ট্র্যাকিং</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                প্রতিটি গ্রাহকের জন্য ইউনিক সদস্য আইডি ও শেয়ারযোগ্য ট্র্যাকিং লিংক—যেখান থেকে কিস্তি ও বকেয়া তাৎক্ষণিক দেখা যায়।
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2.5">
              <CreditCard className="w-6 h-6 text-[#F58220]" />
              <h3 className="text-base font-bold text-slate-900">সহজ অনলাইন পেমেন্ট</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                বিকাশ, নগদ, রকেট বা ব্যাংক ট্রান্সফারের মাধ্যমে ঘরে বসেই কিস্তি জমা দিন এবং এডমিন অনুমোদনের সাথে সাথে রসিদ পান।
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-2.5">
              <Share2 className="w-6 h-6 text-[#0B5D38]" />
              <h3 className="text-base font-bold text-slate-900">থার্মাল ও A4 প্রিন্ট + হোয়াটসঅ্যাপ</h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                মাঠ পর্যায়ে ৮০ মিমি থার্মাল পস রসিদ, অফিসের জন্য A4 স্টেটমেন্ট এবং এক ক্লিকে হোয়াটসঅ্যাপে কিস্তির তথ্য প্রেরণ।
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-white border-t border-slate-200 py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div>© {toBanglaDigits(2026)} সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প · নতুন দিনের স্বপ্ন, আপনার পাশে আমরা</div>
          <div className="flex items-center gap-4">
            <button type="button" onClick={onNavigateAdmin} className="hover:text-[#0B5D38] font-medium">
              স্টাফ ও এডমিন (/admin)
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthTab('login');
                setAuthModalOpen(true);
              }}
              className="hover:text-[#0B5D38] font-medium"
            >
              বিনিয়োগকারী লগইন
            </button>
          </div>
        </div>
      </footer>

      {/* Online Payment Gateway Modal */}
      {payLoan && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">অনলাইন কিস্তি পেমেন্ট গেটওয়ে</h3>
                <p className="text-xs text-slate-500">ঋণ কোড: {payLoan.loan_code}</p>
              </div>
              <button
                type="button"
                onClick={() => setPayLoan(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handlePaymentSubmit} className="p-5 space-y-4 text-sm">
              {paySuccessMsg ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm">
                    {paySuccessMsg}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPayLoan(null)}
                    className="w-full py-2.5 bg-[#0B5D38] text-white font-semibold rounded-lg"
                  >
                    ঠিক আছে
                  </button>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1.5">পেমেন্ট মাধ্যম নির্বাচন করুন</label>
                    <div className="grid grid-cols-4 gap-2">
                      {(
                        [
                          { id: 'bkash', label: 'বিকাশ' },
                          { id: 'nagad', label: 'নগদ' },
                          { id: 'rocket', label: 'রকেট' },
                          { id: 'bank', label: 'ব্যাংক' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPayMethod(m.id)}
                          className={`py-2 text-xs font-semibold rounded-lg border transition-colors ${
                            payMethod === m.id
                              ? 'bg-[#0B5D38] text-white border-[#0B5D38]'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg text-xs text-orange-900">
                    {payMethod === 'bkash' && 'বিকাশ মার্চেন্ট / সেন্ড মানি নম্বর: 01700-000000 (সূর্যোদয়)'}
                    {payMethod === 'nagad' && 'নগদ মার্চেন্ট / সেন্ড মানি নম্বর: 01700-000000 (সূর্যোদয়)'}
                    {payMethod === 'rocket' && 'রকেট অ্যাকাউন্ট নম্বর: 01700-000000-5'}
                    {payMethod === 'bank' && 'সোনালী ব্যাংক · হিসাব নং: 4401201029384 (সূর্যোদয় প্রকল্প)'}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">টাকার পরিমাণ (৳)</label>
                      <input
                        type="number"
                        required
                        min={10}
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">প্রেরকের নম্বর</label>
                      <input
                        type="text"
                        required
                        value={paySenderPhone}
                        onChange={(e) => setPaySenderPhone(e.target.value)}
                        placeholder="017XXXXXXXX"
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">ট্রানজেকশন আইডি (TrxID)</label>
                    <input
                      type="text"
                      required
                      value={payTrxId}
                      onChange={(e) => setPayTrxId(e.target.value)}
                      placeholder="যেমন: BKS889120A"
                      className="w-full px-3 py-2 text-sm font-mono uppercase bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">মন্তব্য (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      value={payNotes}
                      onChange={(e) => setPayNotes(e.target.value)}
                      placeholder="কিস্তি সংক্রান্ত তথ্য"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>

                  {payError && <div className="text-xs text-red-600">{payError}</div>}

                  <button
                    type="submit"
                    disabled={paySubmitting}
                    className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors disabled:opacity-60"
                  >
                    {paySubmitting ? 'জমা হচ্ছে...' : 'পেমেন্ট নিশ্চিত করুন'}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* Auth Modal (Login / Member Self-Registration) */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('login');
                    setAuthError('');
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    authTab === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  সাইন-ইন
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setAuthError('');
                  }}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    authTab === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  গ্রাহক নিবন্ধন
                </button>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {authTab === 'login' ? (
              <form onSubmit={handleLogin} className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    মোবাইল নম্বর / ইমেইল / ইউজারনেম
                  </label>
                  <input
                    type="text"
                    required
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder="017XXXXXXXX বা ইমেইল বা ইউজারনেম"
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">পাসওয়ার্ড</label>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="আপনার পাসওয়ার্ড"
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                {authError && <div className="text-xs text-red-600">{authError}</div>}
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors"
                >
                  {authLoading ? 'যাচাই হচ্ছে...' : 'প্রবেশ করুন'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="p-5 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">পূর্ণ নাম *</label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
                    placeholder="যেমন: মোছাঃ আমেনা বেগম"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">মোবাইল নম্বর *</label>
                    <input
                      type="text"
                      required
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">পাসওয়ার্ড *</label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="কমপক্ষে ৪ অক্ষর"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">পেশা / ব্যবসা</label>
                    <input
                      type="text"
                      value={regOccupation}
                      onChange={(e) => setRegOccupation(e.target.value)}
                      placeholder="মুদি দোকান / দর্জি"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">ইমেইল (ঐচ্ছিক)</label>
                    <input
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="mail@example.com"
                      className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">ঠিকানা</label>
                  <input
                    type="text"
                    value={regAddress}
                    onChange={(e) => setRegAddress(e.target.value)}
                    placeholder="গ্রাম/মহল্লা, থানা, জেলা"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                {authError && <div className="text-xs text-red-600">{authError}</div>}
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg transition-colors"
                >
                  {authLoading ? 'নিবন্ধন হচ্ছে...' : 'অ্যাকাউন্ট তৈরি করুন'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {printData && <PrintModal data={printData} onClose={() => setPrintData(null)} />}
    </div>
  );
}
