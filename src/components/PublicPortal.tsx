import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  KeyRound,
  LogIn,
  Mail,
  MapPin,
  Phone,
  Printer,
  Search,
  Send,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { formatBDT, formatBanglaDate, toBanglaDigits } from '../lib/bijoy';
import { CLIENT_DEFAULT_SITE_CONTENT } from '../lib/defaultSiteContent';
import { compressImageToDataUrl } from '../lib/imageUpload';
import {
  AuthUser,
  InstallmentRecord,
  LoanRecord,
  MemberRecord,
  PaymentRequestRecord,
  SiteContent,
} from '../types';
import { AvatarImg } from './AvatarImg';
import { BanglaQrCard } from './BanglaQrCard';
import { PaidDueSeal } from './OfficialSeal';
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
  onNavigateMember: () => void;
}

export function PublicPortal({
  authUser,
  authToken,
  initialTrackQuery = '',
  onAuthSuccess,
  onLogout,
  onNavigateAdmin,
  onNavigateInvestor,
  onNavigateMember,
}: PublicPortalProps) {
  const [siteContent, setSiteContent] = useState<SiteContent>(CLIENT_DEFAULT_SITE_CONTENT);
  const [summary, setSummary] = useState<PublicSummary | null>(null);

  // Live Hero Carousel State
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);

  // Member Kisti Lookup
  const [searchQuery, setSearchQuery] = useState(initialTrackQuery);
  const [trackData, setTrackData] = useState<TrackResult | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Payment Gateway Modal
  const [payLoan, setPayLoan] = useState<LoanRecord | null>(null);
  const [payMethod, setPayMethod] = useState<'bkash' | 'nagad' | 'rocket' | 'bank' | 'bangla_qr'>('bkash');
  const [payAmount, setPayAmount] = useState('');
  const [paySenderPhone, setPaySenderPhone] = useState('');
  const [payTrxId, setPayTrxId] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [paySuccessMsg, setPaySuccessMsg] = useState('');
  const [payError, setPayError] = useState('');

  // Member Auth Modal (Customer Login / Activate Existing / Self-Registration ONLY)
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'activate' | 'register'>('login');
  const [loginId, setLoginId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [actLookup, setActLookup] = useState('');
  const [actPhone, setActPhone] = useState('');
  const [actPassword, setActPassword] = useState('');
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

  // Contact Inquiry Form
  const [contactForm, setContactForm] = useState({ name: '', phone: '', subject: '', message: '' });
  const [contactSending, setContactSending] = useState(false);
  const [contactReply, setContactReply] = useState<{ ok: boolean; text: string } | null>(null);

  // Print Modal
  const [printData, setPrintData] = useState<PrintableReceiptData | null>(null);

  const slides = siteContent.heroSlides?.length
    ? siteContent.heroSlides
    : CLIENT_DEFAULT_SITE_CONTENT.heroSlides;
  const safeSlideIdx = activeSlideIdx % slides.length;
  const currentSlide = slides[safeSlideIdx];

  useEffect(() => {
    fetch('/api/public/site-content')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && data.siteTitle) setSiteContent(data);
      })
      .catch(() => {});

    fetch('/api/public/summary')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setSummary(data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (carouselPaused || slides.length <= 1) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveSlideIdx((prev) => (prev + 1) % slides.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [carouselPaused, slides.length]);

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
      setTrackError('অনুগ্রহ করে সদস্য নম্বর (যেমন SRJ-001), ঋণ আইডি (J1/25) অথবা মোবাইল নম্বর লিখুন।');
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
        } else if (data.user.role === 'member') {
          onNavigateMember();
        }
      }
    } catch {
      setAuthError('সার্ভারের সাথে সংযোগ ব্যর্থ।');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleActivateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/activate-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lookup: actLookup,
          phone: actPhone,
          password: actPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'অ্যাকাউন্ট সক্রিয় করা যায়নি।');
      } else {
        onAuthSuccess(data.token, data.user);
        setAuthModalOpen(false);
        onNavigateMember();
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
        onNavigateMember();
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

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setProfilePhotoInput(compressed);
    } catch {
      // Ignore invalid image files
    }
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setContactSending(true);
    setContactReply(null);
    try {
      const res = await fetch('/api/public/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(contactForm),
      });
      const data = await res.json();
      if (!res.ok) {
        setContactReply({ ok: false, text: data.error || 'বার্তা পাঠানো যায়নি।' });
      } else {
        setContactReply({ ok: true, text: data.message });
        setContactForm({ name: '', phone: '', subject: '', message: '' });
      }
    } catch {
      setContactReply({ ok: false, text: 'সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।' });
    } finally {
      setContactSending(false);
    }
  };

  const activeLedger = memberDash || trackData;

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* 3-Zone Institutional Top Navigation Bar (Zero Admin/Staff Login Buttons on Front Page) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-8">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setTrackData(null);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-[#0B5D38] whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/app-icon-favicon_77865b28.svg"
              alt="সূর্যোদয়"
              className="w-8 h-8 rounded-lg object-contain"
            />
            <span>সূর্যোদয় ক্ষুদ্রঋণ</span>
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#about" className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0">
              আমাদের সম্পর্কে
            </a>
            <a href="#what-we-do" className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0">
              আমরা যা করি
            </a>
            <a href="#where-we-work" className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0">
              কর্মক্ষেত্র
            </a>
            <a href="#lookup" className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0">
              কিস্তি যাচাই
            </a>
            <a href="#contact" className="hover:text-[#0B5D38] transition-colors whitespace-nowrap shrink-0">
              যোগাযোগ
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {authUser ? (
              <div className="flex items-center gap-1.5 sm:gap-2">
                {['superadmin', 'admin', 'staff', 'viewer'].includes(authUser.role) && (
                  <button
                    type="button"
                    onClick={onNavigateAdmin}
                    className="px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    প্যানেলে ফিরুন
                  </button>
                )}
                {authUser.role === 'investor' && (
                  <button
                    type="button"
                    onClick={onNavigateInvestor}
                    className="px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    বিনিয়োগ পোর্টাল
                  </button>
                )}
                {authUser.role === 'member' && (
                  <button
                    type="button"
                    onClick={onNavigateMember}
                    className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">আমার প্রোফাইল (A–Z)</span>
                    <span className="sm:hidden">প্রোফাইল</span>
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
                গ্রাহক লগইন
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Institutional Breadcrumb Strip (Inspired by BRAC Layout) */}
        <div className="bg-slate-50 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
            <span>{siteContent.heroBreadcrumb}</span>
            <span className="text-[#0B5D38] font-medium">{siteContent.motto}</span>
          </div>
        </div>

        {/* Live Rotating Full-Width Editorial Hero Banner Carousel */}
        <section
          aria-label="প্রকল্পের মাঠ পর্যায়ের আলোকচিত্র"
          onMouseEnter={() => setCarouselPaused(true)}
          onMouseLeave={() => setCarouselPaused(false)}
          className="relative w-full h-[460px] sm:h-[520px] lg:h-[580px] overflow-hidden bg-slate-900"
        >
          {slides.map((slide, idx) => {
            const isActive = idx === safeSlideIdx;
            return (
              <div
                key={slide.id || idx}
                className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                  isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                }`}
              >
                <img
                  src={slide.imageUrl}
                  alt={slide.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover object-center"
                />
                {/* Measured Contrast Scrim */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/15" />
              </div>
            );
          })}

          {/* Foreground Editorial Typography Overlay */}
          <div className="relative z-20 h-full max-w-7xl mx-auto px-4 sm:px-6 flex flex-col justify-end pb-12 sm:pb-16">
            <div className="max-w-2xl space-y-4 text-white">
              <div className="flex items-center gap-2 text-xs font-medium text-amber-300 tracking-wide">
                <span>{siteContent.siteTitle}</span>
                <span aria-hidden="true">·</span>
                <span>{currentSlide.location}</span>
              </div>
              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-tight text-balance">
                {currentSlide.title}
              </h1>
              <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-xl">
                {currentSlide.subtitle}
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                <a
                  href="#lookup"
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#F58220] hover:bg-orange-600 rounded-lg transition-colors whitespace-nowrap"
                >
                  কিস্তি ও হিসাব যাচাই করুন
                  <ArrowRight className="w-4 h-4" />
                </a>
                {!authUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('activate');
                        setAuthError('');
                        setAuthModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-medium text-white bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/30 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <KeyRound className="w-4 h-4" />
                      পুরোনো গ্রাহক অ্যাকাউন্ট সক্রিয়
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthTab('register');
                        setAuthError('');
                        setAuthModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-medium text-white bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/30 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <UserPlus className="w-4 h-4" />
                      সদস্য নিবন্ধন
                    </button>
                  </>
                ) : authUser.role === 'member' ? (
                  <button
                    type="button"
                    onClick={onNavigateMember}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] border border-emerald-400/30 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <UserCheck className="w-4 h-4" />
                    আমার A–Z প্রোফাইল খুলুন
                  </button>
                ) : null}
              </div>
            </div>

            {/* Slide Controls & Progress Indicators */}
            <div className="mt-8 flex items-center justify-between gap-4 border-t border-white/20 pt-4">
              <div className="flex items-center gap-2">
                {slides.map((s, idx) => (
                  <button
                    key={s.id || idx}
                    type="button"
                    aria-label={`স্লাইড ${toBanglaDigits(idx + 1)}`}
                    onClick={() => setActiveSlideIdx(idx)}
                    className={`h-1.5 rounded-full transition-all duration-300 ${
                      idx === safeSlideIdx ? 'w-10 bg-[#F58220]' : 'w-4 bg-white/40 hover:bg-white/70'
                    }`}
                  />
                ))}
                <span className="ml-2 text-xs font-mono tabular-nums text-white/80">
                  {toBanglaDigits(safeSlideIdx + 1)} / {toBanglaDigits(slides.length)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="পূর্ববর্তী ছবি"
                  onClick={() => setActiveSlideIdx((prev) => (prev - 1 + slides.length) % slides.length)}
                  className="p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/20 transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="পরবর্তী ছবি"
                  onClick={() => setActiveSlideIdx((prev) => (prev + 1) % slides.length)}
                  className="p-2 rounded-lg bg-white/15 hover:bg-white/25 text-white border border-white/20 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Instant Member Kisti Lookup & Live 4-Column Impact Metrics */}
        <section id="lookup" className="bg-slate-50 border-b border-slate-200 py-12">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-5 space-y-2">
                  <div className="text-xs font-semibold text-[#0B5D38]">গ্রাহক স্ব-সেবা ও ডিজিটাল পাসবুক</div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900">
                    তাৎক্ষণিক কিস্তি ও বকেয়া যাচাই
                  </h2>
                  <p className="text-sm text-slate-600">
                    ঋণ আইডি (<span className="font-mono">J1/25</span>), সদস্য নম্বর (<span className="font-mono">SRJ-001</span>) বা মোবাইল নম্বর দিয়ে নিজের হিসাব দেখুন ও অনলাইনে কিস্তি জমা দিন।
                  </p>
                </div>

                <div className="lg:col-span-7 space-y-3">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleTrackSearch();
                    }}
                    className="flex flex-col sm:flex-row gap-2.5"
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

                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>নমুনা অনুসন্ধান:</span>
                    {['J1/25', 'SRJ-001', '01972807001', 'Nov161/26'].map((sample) => (
                      <button
                        key={sample}
                        type="button"
                        onClick={() => {
                          setSearchQuery(sample);
                          handleTrackSearch(sample);
                        }}
                        className="font-mono text-slate-700 hover:text-[#0B5D38] underline underline-offset-2 px-1"
                      >
                        {sample}
                      </button>
                    ))}
                  </div>

                  {trackError && (
                    <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
                      {trackError}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Active Member Tracking / Authenticated Member Dashboard */}
            {activeLedger && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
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
                        {activeLedger.member.occupation || 'ব্যবসা'} — {activeLedger.member.address || 'বন্দর, নারায়ণগঞ্জ-১৪০০'}
                      </div>
                      {!activeLedger.member.photo_url && (
                        <div className="text-[11px] text-amber-700 mt-0.5">
                          প্রোফাইল ছবি যুক্ত নেই {memberDash ? '— নিচ থেকে আপলোড করুন' : '— লগইন করে আপলোড করতে পারবেন'}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!authUser && (
                      <button
                        type="button"
                        onClick={() => {
                          setActLookup(activeLedger.member.member_no);
                          setActPhone(activeLedger.member.phone || '');
                          setActPassword('');
                          setAuthError('');
                          setAuthTab('activate');
                          setAuthModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        A–Z প্রোফাইল সক্রিয় করুন
                      </button>
                    )}
                    {authUser?.role === 'member' && (
                      <button
                        type="button"
                        onClick={onNavigateMember}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-emerald-900 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        পূর্ণাঙ্গ A–Z পোর্টাল
                      </button>
                    )}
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
                          allLoans: activeLedger.loans,
                          allInstallments: activeLedger.installments,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      রসিদ / A4 পাসবুক
                    </button>
                  </div>
                </div>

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
                                {loan.loan_code} ·{' '}
                                {loan.frequency === 'weekly'
                                  ? 'সাপ্তাহিক কিস্তি'
                                  : loan.frequency === 'monthly'
                                  ? 'মাসিক কিস্তি'
                                  : 'দৈনিক কিস্তি'}
                              </div>
                              <div className="text-base font-bold text-slate-900 mt-0.5">{loan.purpose || 'ক্ষুদ্রঋণ'}</div>
                            </div>
                            <PaidDueSeal
                              status={loan.status === 'closed' || due <= 0 ? 'paid' : loan.paid_amount > 0 ? 'partial' : 'due'}
                              dueAmount={due}
                              compact
                            />
                          </div>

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
                                      allLoans: activeLedger.loans,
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
            )}

            {/* 4-Column Live Impact KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">নিবন্ধিত সদস্য ও ঋণ হিসাব</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {summary ? `${toBanglaDigits(summary.memberCount)} জন` : '—'}
                </div>
              </div>
              <div className="p-5 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">মোট ঋণ বিতরণ</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {summary ? formatBDT(summary.totalDisbursed) : '—'}
                </div>
              </div>
              <div className="p-5 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">মোট কিস্তি আদায়</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#0B5D38] mt-1">
                  {summary ? formatBDT(summary.totalCollected) : '—'}
                </div>
              </div>
              <div className="p-5 rounded-xl bg-white border border-slate-200">
                <div className="text-xs text-slate-500">সম্মিলিত মূলধন তহবিল</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#F58220] mt-1">
                  {summary ? formatBDT(summary.investorCapital) : '—'}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: About Us / Who We Are (আমরা কারা ও আমাদের লক্ষ্য) */}
        <section id="about" className="py-16 bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#0B5D38]">
                    <span>{siteContent.about.kicker}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-500 font-normal">স্থাপিত: {siteContent.about.established}</span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 leading-snug text-balance">
                    {siteContent.about.title}
                  </h2>
                  <p className="text-base text-slate-600 leading-relaxed">{siteContent.about.description}</p>
                </div>

                <div className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5">
                  <div className="text-xs font-semibold text-[#F58220]">আমাদের রূপকল্প (Vision)</div>
                  <p className="text-sm font-medium text-slate-800 leading-relaxed">{siteContent.about.vision}</p>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                  <img
                    src={siteContent.about.imageUrl}
                    alt={siteContent.about.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-slate-200">
              {siteContent.about.pillars.map((pillar, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="text-xs font-mono text-[#0B5D38] font-semibold">
                    {toBanglaDigits(String(idx + 1).padStart(2, '0'))}.
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{pillar.title}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{pillar.description}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION: What We Do (আমরা যা করি — Asymmetric Bento Grid) */}
        <section id="what-we-do" className="py-16 bg-slate-50 border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-10">
            <div className="max-w-2xl space-y-2">
              <div className="text-xs font-semibold text-[#0B5D38]">{siteContent.whatWeDo.kicker}</div>
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 text-balance">
                {siteContent.whatWeDo.title}
              </h2>
              <p className="text-sm sm:text-base text-slate-600">{siteContent.whatWeDo.subtitle}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {siteContent.whatWeDo.programs.map((prog, idx) => {
                const isLead = idx === 0;
                return (
                  <article
                    key={prog.code + idx}
                    className={`bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col justify-between ${
                      isLead ? 'md:col-span-2 lg:col-span-2' : ''
                    }`}
                  >
                    <div className={`overflow-hidden bg-slate-100 ${isLead ? 'h-64 sm:h-72' : 'h-48'}`}>
                      <img
                        src={prog.imageUrl}
                        alt={prog.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-6 space-y-2.5 flex-1 flex flex-col justify-between">
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-[#0B5D38]">{prog.code}.</span>
                          <span aria-hidden="true">·</span>
                          <span>{prog.highlight}</span>
                        </div>
                        <h3 className="text-lg font-bold text-slate-900">{prog.title}</h3>
                        <p className="text-sm text-slate-600 leading-relaxed">{prog.summary}</p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* SECTION: Where We Work (আমরা যেখানে কাজ করি) */}
        <section id="where-we-work" className="py-16 bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={siteContent.whereWeWork.imageUrl}
                  alt={siteContent.whereWeWork.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="space-y-3">
                <div className="text-xs font-semibold text-[#0B5D38]">{siteContent.whereWeWork.kicker}</div>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 text-balance">
                  {siteContent.whereWeWork.title}
                </h2>
                <p className="text-base text-slate-600 leading-relaxed">
                  {siteContent.whereWeWork.description}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {siteContent.whereWeWork.regions.map((region, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium text-slate-800 flex items-center gap-2.5"
                  >
                    <MapPin className="w-4 h-4 text-[#F58220] shrink-0" />
                    <span>{region}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: Contact Us & Inquiry Form (যোগাযোগ) */}
        <section id="contact" className="py-16 bg-slate-50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-10">
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-[#0B5D38]">{siteContent.contact.kicker}</div>
                <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 text-balance">
                  {siteContent.contact.title}
                </h2>
                <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                  {siteContent.contact.description}
                </p>
              </div>

              <div className="space-y-4 text-sm text-slate-700">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#0B5D38] mt-1 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">প্রধান কার্যালয়</div>
                    <div className="font-medium text-slate-900">{siteContent.contact.address}</div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Phone className="w-4 h-4 text-[#0B5D38] mt-1 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">হটলাইন ও হোয়াটসঅ্যাপ</div>
                    <div className="font-mono font-medium text-slate-900">{siteContent.contact.phone}</div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Mail className="w-4 h-4 text-[#0B5D38] mt-1 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">ইমেইল</div>
                    <div className="font-mono font-medium text-slate-900">{siteContent.contact.email}</div>
                  </div>
                </div>
                <div className="flex items-start gap-3">
                  <Clock className="w-4 h-4 text-[#0B5D38] mt-1 shrink-0" />
                  <div>
                    <div className="text-xs text-slate-500">অফিস সময়</div>
                    <div className="font-medium text-slate-900">{siteContent.contact.hours}</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7">
              <form
                onSubmit={handleContactSubmit}
                className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-4"
              >
                <h3 className="text-lg font-bold text-slate-900">সরাসরি বার্তা পাঠান</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">আপনার নাম *</label>
                    <input
                      type="text"
                      required
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                      placeholder="পূর্ণ নাম লিখুন"
                      className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">মোবাইল নম্বর *</label>
                    <input
                      type="text"
                      required
                      value={contactForm.phone}
                      onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                      placeholder="017XXXXXXXX"
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">বিষয়</label>
                  <input
                    type="text"
                    value={contactForm.subject}
                    onChange={(e) => setContactForm({ ...contactForm, subject: e.target.value })}
                    placeholder="যেমন: নতুন ঋণ আবেদন / কিস্তি সংক্রান্ত তথ্য"
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">আপনার বার্তা *</label>
                  <textarea
                    rows={4}
                    required
                    value={contactForm.message}
                    onChange={(e) => setContactForm({ ...contactForm, message: e.target.value })}
                    placeholder="বিস্তারিত লিখুন..."
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                {contactReply && (
                  <div
                    className={`p-3 rounded-lg text-xs border ${
                      contactReply.ok
                        ? 'bg-emerald-50 border-emerald-200 text-[#0B5D38]'
                        : 'bg-red-50 border-red-200 text-red-700'
                    }`}
                  >
                    {contactReply.text}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={contactSending}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors"
                >
                  <Send className="w-4 h-4" />
                  {contactSending ? 'পাঠানো হচ্ছে...' : 'বার্তা পাঠান'}
                </button>
              </form>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Institutional Footer (Zero Admin/Staff Links on Front Page) */}
      <footer className="bg-white border-t border-slate-200 py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2.5">
            <img
              src="/assets/aistudio/app-icon-favicon_77865b28.svg"
              alt="সূর্যোদয়"
              className="w-6 h-6 rounded object-contain"
            />
            <span>
              © {toBanglaDigits(2026)} {siteContent.siteTitle} · {siteContent.motto}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#about" className="hover:text-[#0B5D38]">
              আমাদের সম্পর্কে
            </a>
            <a href="#what-we-do" className="hover:text-[#0B5D38]">
              আমরা যা করি
            </a>
            <a href="#where-we-work" className="hover:text-[#0B5D38]">
              কর্মক্ষেত্র
            </a>
            <a href="#contact" className="hover:text-[#0B5D38]">
              যোগাযোগ
            </a>
            <button
              type="button"
              onClick={() => {
                setAuthTab('register');
                setAuthModalOpen(true);
              }}
              className="text-[#0B5D38] font-semibold hover:underline"
            >
              নতুন গ্রাহক নিবন্ধন
            </button>
          </div>
        </div>
      </footer>

      {/* Online Payment Gateway Modal */}
      {payLoan && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-xl border border-slate-200 w-full max-w-md max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50 shrink-0">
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

            <form onSubmit={handlePaymentSubmit} className="p-5 space-y-4 text-sm overflow-y-auto">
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
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                      {(
                        [
                          { id: 'bkash', label: 'বিকাশ' },
                          { id: 'nagad', label: 'নগদ' },
                          { id: 'rocket', label: 'রকেট' },
                          { id: 'bank', label: 'ব্যাংক' },
                          { id: 'bangla_qr', label: 'বাংলা QR' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPayMethod(m.id)}
                          className={`py-2 px-1 text-xs font-semibold rounded-lg border whitespace-nowrap transition-colors ${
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

                  {payMethod === 'bangla_qr' ? (
                    <BanglaQrCard
                      merchantId={siteContent.contact.banglaQrMerchant || 'SURJODOY-BD-1400'}
                      customQrImageUrl={siteContent.contact.banglaQrImageUrl}
                      amount={Number(payAmount) || undefined}
                      memberNo={activeLedger?.member.member_no}
                      loanCode={payLoan.loan_code}
                    />
                  ) : (
                    <div className="p-3 bg-orange-50 border border-orange-200 rounded-lg text-xs text-orange-900">
                      {payMethod === 'bkash' &&
                        `বিকাশ মার্চেন্ট / সেন্ড মানি নম্বর: ${siteContent.contact.bkashMerchant} (সূর্যোদয়)`}
                      {payMethod === 'nagad' &&
                        `নগদ মার্চেন্ট / সেন্ড মানি নম্বর: ${siteContent.contact.nagadMerchant} (সূর্যোদয়)`}
                      {payMethod === 'rocket' &&
                        `রকেট অ্যাকাউন্ট নম্বর: ${siteContent.contact.rocketMerchant || `${siteContent.contact.phone}-5`}`}
                      {payMethod === 'bank' &&
                        (siteContent.contact.bankDetails ||
                          'সোনালী ব্যাংক · হিসাব নং: 4401201029384 (সূর্যোদয় প্রকল্প)')}
                    </div>
                  )}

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

      {/* Customer Auth Modal (Customer Login / Member Self-Registration ONLY) */}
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
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    authTab === 'login' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  সাইন-ইন
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('activate');
                    setAuthError('');
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    authTab === 'activate' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  পুরোনো সক্রিয়
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('register');
                    setAuthError('');
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                    authTab === 'register' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  নতুন নিবন্ধন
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
                    মোবাইল নম্বর / সদস্য নং / ইমেইল
                  </label>
                  <input
                    type="text"
                    required
                    value={loginId}
                    onChange={(e) => setLoginId(e.target.value)}
                    placeholder="017XXXXXXXX বা SRJ-001"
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
                  {authLoading ? 'যাচাই হচ্ছে...' : 'আমার প্রোফাইলে প্রবেশ করুন'}
                </button>
                <div className="pt-2 border-t border-slate-100 text-center text-xs text-slate-500">
                  আগে থেকে ঋণ চলমান থাকলে{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('activate');
                      setAuthError('');
                    }}
                    className="text-[#0B5D38] font-semibold hover:underline"
                  >
                    সদস্য নং ও মোবাইল দিয়ে পাসওয়ার্ড সেট করুন
                  </button>
                </div>
              </form>
            ) : authTab === 'activate' ? (
              <form onSubmit={handleActivateMember} className="p-5 space-y-3.5">
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-900">
                  ইতিপূর্বে ঋণ নেওয়া সকল গ্রাহক আপনার <strong>সদস্য নং (SRJ-...) বা ঋণ কোড (J1/25)</strong> এবং নিবন্ধিত মোবাইল নম্বর যাচাই করে নিজস্ব লগইন পাসওয়ার্ড তৈরি করতে পারবেন।
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">সদস্য নং বা ঋণ কোড *</label>
                  <input
                    type="text"
                    required
                    value={actLookup}
                    onChange={(e) => setActLookup(e.target.value)}
                    placeholder="যেমন: SRJ-001 অথবা J1/25"
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">নিবন্ধিত মোবাইল নম্বর *</label>
                  <input
                    type="text"
                    required
                    value={actPhone}
                    onChange={(e) => setActPhone(e.target.value)}
                    placeholder="01XXXXXXXXX"
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">নতুন পাসওয়ার্ড সেট করুন *</label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    value={actPassword}
                    onChange={(e) => setActPassword(e.target.value)}
                    placeholder="কমপক্ষে ৪ অক্ষর"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                {authError && <div className="text-xs text-red-600">{authError}</div>}
                <button
                  type="submit"
                  disabled={authLoading}
                  className="w-full py-2.5 text-sm font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors"
                >
                  {authLoading ? 'সক্রিয় হচ্ছে...' : 'পাসওয়ার্ড সেট ও লগইন করুন'}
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
