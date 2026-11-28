import { useEffect, useState } from 'react';
import { ArrowLeft, Camera, LogOut, Printer, Save } from 'lucide-react';
import { formatBDT, formatBanglaDate, toBanglaDigits } from '../lib/bijoy';
import { compressImageToDataUrl } from '../lib/imageUpload';
import { AuthUser, InvestorRecord, InvestorTransaction } from '../types';
import { AvatarImg } from './AvatarImg';
import { SurjodoyAutoSeal } from './OfficialSeal';

interface InvestorPortalProps {
  authToken: string;
  authUser: AuthUser;
  onLogout: () => void;
  onBackHome: () => void;
}

export function InvestorPortal({ authToken, authUser, onLogout, onBackHome }: InvestorPortalProps) {
  const [investor, setInvestor] = useState<InvestorRecord | null>(null);
  const [transactions, setTransactions] = useState<InvestorTransaction[]>([]);
  const [fundSummary, setFundSummary] = useState<{
    totalPoolCapital: number;
    totalDisbursed: number;
    totalCollected: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Editable Profile fields
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/investor/dashboard', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'তথ্য লোড করা যায়নি।');
      } else {
        setInvestor(data.investor);
        setTransactions(data.transactions || []);
        setFundSummary(data.fundSummary || null);
        setEmail(data.investor.email || '');
        setPhone(data.investor.phone || '');
        setPhotoUrl(data.investor.photo_url || '');
      }
    } catch {
      setError('সার্ভারের সাথে সংযোগ বিচ্ছিন্ন।');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [authToken]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/member/profile', {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ email, phone, photoUrl }),
    });
    if (res.ok) {
      setSavedMsg('প্রোফাইল তথ্য সংরক্ষণ করা হয়েছে।');
      loadData();
      setTimeout(() => setSavedMsg(''), 3000);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setPhotoUrl(compressed);
      const res = await fetch('/api/member/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ photoUrl: compressed }),
      });
      if (res.ok) {
        setSavedMsg('প্রোফাইল ছবি আপলোড ও সংরক্ষণ হয়েছে।');
        loadData();
        setTimeout(() => setSavedMsg(''), 3000);
      }
    } catch {
      setSavedMsg('ছবি আপলোড করা যায়নি।');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="no-print bg-white border-b border-slate-200 px-4 sm:px-6 min-h-16 py-2.5 sm:py-0 flex flex-wrap items-center justify-between gap-3 sm:gap-6">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/aistudio/app-icon-favicon_77865b28.svg"
            alt="সূর্যোদয়"
            className="w-8 h-8 rounded-lg object-contain shrink-0"
          />
          <span className="font-bold text-sm sm:text-base text-slate-900 truncate">
            বিনিয়োগকারী পোর্টাল — {authUser.fullName}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 text-xs font-medium text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            A4 প্রিন্ট
          </button>
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            মূল পাতা
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 rounded-lg whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            লগআউট
          </button>
        </div>
      </header>

      <main id="print-surface" className="print-a4 max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {loading ? (
          <div className="p-10 text-center text-sm text-slate-500">তথ্য লোড হচ্ছে...</div>
        ) : error ? (
          <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">{error}</div>
        ) : investor ? (
          <>
            {/* Header Summary */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="relative">
                  <AvatarImg src={photoUrl || investor.photo_url} name={investor.full_name} sizeClass="w-16 h-16" />
                  <label
                    className="no-print absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#0B5D38] hover:bg-[#074227] text-white flex items-center justify-center shadow cursor-pointer border-2 border-white"
                    title="ছবি আপলোড বা পরিবর্তন করুন"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleFileChange(e.target.files?.[0])}
                    />
                  </label>
                </div>
                <div>
                  <div className="text-xs text-slate-500 font-mono">
                    {investor.investor_code} · @{investor.username} · যোগদান: {formatBanglaDate(investor.joined_at)}
                  </div>
                  <h1 className="text-xl font-bold text-slate-900 mt-0.5">{investor.full_name}</h1>
                  <div className="text-xs text-slate-600 mt-0.5 flex flex-wrap gap-x-3">
                    <span>
                      অংশীদারিত্বের হার: <strong className="font-mono text-[#0B5D38]">{toBanglaDigits(investor.share_percent)}%</strong>
                    </span>
                    {investor.father_name && <span>পিতা: {investor.father_name}</span>}
                    {investor.nid && <span className="font-mono">NID: {toBanglaDigits(investor.nid)}</span>}
                  </div>
                  {!(photoUrl || investor.photo_url) && (
                    <label className="no-print mt-1.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1 cursor-pointer hover:bg-amber-100">
                      <Camera className="w-3 h-3" />
                      ছবি যুক্ত নেই — আপনার ছবি আপলোড করুন
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => handleFileChange(e.target.files?.[0])}
                      />
                    </label>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-4 self-start sm:self-center">
                <SurjodoyAutoSeal refCode={investor.investor_code} size="sm" />
                <img
                  src="/assets/aistudio/logo-horizontal-color_0a22b5ab.svg"
                  alt="সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প"
                  className="h-11 object-contain"
                />
              </div>
            </div>

            {/* KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">মোট মূলধন ও সঞ্চয়</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {formatBDT(investor.invested_amount)}
                </div>
                {(investor.initial_capital !== undefined || investor.monthly_savings !== undefined) && (
                  <div className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                    মূলধন {formatBDT(investor.initial_capital || 0)} + সঞ্চয় {formatBDT(investor.monthly_savings || 0)}
                  </div>
                )}
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">অর্জিত আনুপাতিক মুনাফা</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#0B5D38] mt-1">
                  {formatBDT(investor.total_profit_earned)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">উত্তোলিত লভ্যাংশ</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-700 mt-1">
                  {formatBDT(investor.profit_withdrawn)}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <div className="text-xs text-slate-500">নিট প্রাপ্য লভ্যাংশ</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-[#F58220] mt-1">
                  {formatBDT(Math.max(0, investor.total_profit_earned - investor.profit_withdrawn))}
                </div>
              </div>
            </div>

            {fundSummary && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="text-slate-500">প্রকল্পের মোট পুঁজি তহবিল:</span>{' '}
                  <strong className="font-mono tabular-nums text-slate-900">{formatBDT(fundSummary.totalPoolCapital)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">মাঠে বিতরণকৃত ঋণ:</span>{' '}
                  <strong className="font-mono tabular-nums text-slate-900">{formatBDT(fundSummary.totalDisbursed)}</strong>
                </div>
                <div>
                  <span className="text-slate-500">মোট কিস্তি আদায়:</span>{' '}
                  <strong className="font-mono tabular-nums text-[#0B5D38]">{formatBDT(fundSummary.totalCollected)}</strong>
                </div>
              </div>
            )}

            {/* Profile Edit Form */}
            <form
              onSubmit={handleSaveProfile}
              className="no-print bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h2 className="text-base font-semibold text-slate-900">ব্যক্তিগত তথ্য ও প্রোফাইল ছবি হালনাগাদ</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">মোবাইল নম্বর</label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="017XXXXXXXX"
                    className="w-full px-3 py-2 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">ইমেইল ঠিকানা</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="investor@example.com"
                    className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">প্রোফাইল ছবি আপলোড</label>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => handleFileChange(e.target.files?.[0])}
                    className="w-full text-xs text-slate-600 file:mr-2 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-slate-200 file:text-slate-800"
                  />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg"
                >
                  <Save className="w-3.5 h-3.5" />
                  তথ্য সংরক্ষণ করুন
                </button>
                {savedMsg && <span className="text-xs font-medium text-[#0B5D38]">{savedMsg}</span>}
              </div>
            </form>

            {/* Transactions Table */}
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">বিনিয়োগ ও লভ্যাংশ বিবরণী</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-5 py-3 font-semibold">তারিখ</th>
                      <th className="px-5 py-3 font-semibold">লেনদেনের ধরন</th>
                      <th className="px-5 py-3 font-semibold">বিবরণ</th>
                      <th className="px-5 py-3 font-semibold text-right">পরিমাণ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {transactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3">{formatBanglaDate(tx.tx_date)}</td>
                        <td className="px-5 py-3 font-semibold">
                          {tx.tx_type === 'savings'
                            ? 'মাসিক সঞ্চয় জমা'
                            : tx.tx_type === 'deposit'
                            ? 'মূলধন জমা'
                            : tx.tx_type === 'profit'
                            ? 'লভ্যাংশ বণ্টন'
                            : 'লভ্যাংশ উত্তোলন'}
                        </td>
                        <td className="px-5 py-3 text-slate-600">{tx.note || '—'}</td>
                        <td className="px-5 py-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatBDT(tx.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
              <span>সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প · বন্দর, নারায়ণগঞ্জ-১৪০০</span>
              <span>স্বয়ংক্রিয় বিনিয়োগকারী হিসাব বিবরণী</span>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
