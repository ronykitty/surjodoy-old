import { useState } from 'react';
import { Printer, Share2, X } from 'lucide-react';
import { formatBDT, formatBanglaDate, toBanglaDigits } from '../lib/bijoy';
import { InstallmentRecord, LoanRecord, MemberRecord } from '../types';
import { AvatarImg } from './AvatarImg';
import { PaidDueSeal, SurjodoyAutoSeal } from './OfficialSeal';

export interface PrintableReceiptData {
  member: Pick<MemberRecord, 'member_no' | 'name' | 'phone' | 'address' | 'occupation'> &
    Partial<Pick<MemberRecord, 'photo_url' | 'father_or_husband' | 'nid' | 'joined_at'>>;
  loan?: Pick<
    LoanRecord,
    'loan_code' | 'principal_amount' | 'total_payable' | 'paid_amount' | 'paid_installments' | 'total_installments' | 'next_due_date'
  > &
    Partial<Pick<LoanRecord, 'status' | 'start_date' | 'purpose'>>;
  allLoans?: LoanRecord[];
  installment?: Pick<
    InstallmentRecord,
    'receipt_no' | 'installment_no' | 'amount' | 'paid_at' | 'payment_method' | 'trx_id' | 'collected_by'
  >;
  allInstallments?: InstallmentRecord[];
}

export function PrintModal({
  data,
  onClose,
  allowSealToggle = false,
}: {
  data: PrintableReceiptData;
  onClose: () => void;
  allowSealToggle?: boolean;
}) {
  const [mode, setMode] = useState<'thermal' | 'a4' | 'passbook'>(
    data.installment ? 'thermal' : data.allLoans && data.allLoans.length > 1 ? 'passbook' : 'a4'
  );
  const [autoSealToggle, setAutoSealToggle] = useState(true);
  const [paidDueSealToggle, setPaidDueSealToggle] = useState(true);
  const showAutoSeal = allowSealToggle ? autoSealToggle : true;
  const showPaidDueSeal = allowSealToggle ? paidDueSealToggle : true;

  const trackUrl = `${window.location.origin}/?track=${encodeURIComponent(data.member.member_no)}`;
  const remaining = data.loan ? Math.max(0, data.loan.total_payable - data.loan.paid_amount) : 0;
  const isLoanFullyPaid = data.loan ? remaining <= 0 || data.loan.status === 'closed' : false;

  const loansForPassbook =
    data.allLoans && data.allLoans.length > 0
      ? data.allLoans
      : data.loan
      ? [data.loan as LoanRecord]
      : [];
  const totalPassbookPrincipal = loansForPassbook.reduce((s, l) => s + Number(l.principal_amount || 0), 0);
  const totalPassbookPayable = loansForPassbook.reduce((s, l) => s + Number(l.total_payable || 0), 0);
  const totalPassbookPaid = loansForPassbook.reduce((s, l) => s + Number(l.paid_amount || 0), 0);
  const totalPassbookDue = Math.max(0, totalPassbookPayable - totalPassbookPaid);

  const handleWhatsAppShare = () => {
    const cleanPhone = (data.member.phone || '').replace(/\D/g, '');
    const bdPhone = cleanPhone.startsWith('88') ? cleanPhone : `88${cleanPhone}`;
    const lines = [
      `*সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প*`,
      `"নতুন দিনের স্বপ্ন, আপনার পাশে আমরা"`,
      `--------------------`,
      `সদস্য: ${data.member.name} (${data.member.member_no})`,
      data.installment
        ? `রসিদ নং: ${data.installment.receipt_no}\nকিস্তি নং: ${toBanglaDigits(data.installment.installment_no)}\nজমাকৃত টাকা: ${formatBDT(data.installment.amount)}`
        : '',
      data.loan
        ? `ঋণ কোড: ${data.loan.loan_code}\nমোট পরিশোধ: ${formatBDT(data.loan.paid_amount)} (${toBanglaDigits(data.loan.paid_installments)}/${toBanglaDigits(data.loan.total_installments)} কিস্তি)\nঅবশিষ্ট বকেয়া: ${formatBDT(remaining)}`
        : '',
      `অনলাইন ট্র্যাকিং লিংক: ${trackUrl}`,
    ]
      .filter(Boolean)
      .join('\n');

    const waUrl = `https://wa.me/${bdPhone}?text=${encodeURIComponent(lines)}`;
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-xl border border-slate-200 w-full max-w-4xl overflow-hidden shadow-xl">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-slate-50 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
              <button
                type="button"
                onClick={() => setMode('thermal')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'thermal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                থার্মাল প্রিন্ট (৮০ মিমি)
              </button>
              <button
                type="button"
                onClick={() => setMode('a4')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'a4' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                A4 স্টেটমেন্ট
              </button>
              <button
                type="button"
                onClick={() => setMode('passbook')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === 'passbook' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                পূর্ণাঙ্গ পাসবুক (A4)
              </button>
            </div>

            {allowSealToggle && (
              <div className="flex items-center gap-3 text-xs text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoSealToggle}
                    onChange={(e) => setAutoSealToggle(e.target.checked)}
                    className="rounded border-slate-300 text-[#0B5D38]"
                  />
                  <span>সূর্যোদয় অটো সীল</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={paidDueSealToggle}
                    onChange={(e) => setPaidDueSealToggle(e.target.checked)}
                    className="rounded border-slate-300 text-[#0B5D38]"
                  />
                  <span>পেইড / ডিউ সীল</span>
                </label>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleWhatsAppShare}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-900 bg-emerald-100 hover:bg-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Share2 className="w-3.5 h-3.5" />
              হোয়াটসঅ্যাপ শেয়ার
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-[#0B5D38] hover:bg-[#074227] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              প্রিন্ট করুন
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200/60"
              aria-label="বন্ধ করুন"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Canvas */}
        <div className="p-3 sm:p-6 bg-slate-100 max-h-[78vh] overflow-auto flex justify-start md:justify-center">
          {mode === 'thermal' ? (
            <div
              id="print-surface"
              className="print-thermal w-[310px] shrink-0 mx-auto bg-white text-black p-5 border border-slate-300 font-sans text-xs leading-relaxed"
            >
              <div className="text-center border-b border-dashed border-black pb-3 mb-3">
                <img
                  src="/assets/aistudio/logo-stacked-black-thermal-384px_cf823b2a.png"
                  alt="সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প"
                  className="h-16 mx-auto mb-1.5 object-contain"
                />
                <div className="text-[11px] font-medium">নতুন দিনের স্বপ্ন, আপনার পাশে আমরা</div>
                <div className="text-[10px] text-slate-700">বন্দর, নারায়ণগঞ্জ-১৪০০</div>
                <div className="text-[10px] font-semibold mt-1">কিস্তি আদায়ের রসিদ</div>
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-2.5 mb-2.5 text-[11px]">
                <div className="flex justify-between">
                  <span>সদস্য নং:</span>
                  <span className="font-bold">{data.member.member_no}</span>
                </div>
                <div className="flex justify-between">
                  <span>নাম:</span>
                  <span className="font-sans font-semibold">{data.member.name}</span>
                </div>
                <div className="flex justify-between">
                  <span>মোবাইল:</span>
                  <span>{toBanglaDigits(data.member.phone)}</span>
                </div>
                {data.loan && (
                  <div className="flex justify-between">
                    <span>ঋণ কোড:</span>
                    <span>{data.loan.loan_code}</span>
                  </div>
                )}
              </div>

              {data.installment && (
                <div className="space-y-1 border-b border-dashed border-black pb-2.5 mb-2.5 text-[11px]">
                  <div className="flex justify-between">
                    <span>রসিদ নং:</span>
                    <span className="font-bold">{data.installment.receipt_no}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>তারিখ:</span>
                    <span className="font-sans">{formatBanglaDate(data.installment.paid_at)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>কিস্তি নং:</span>
                    <span>{toBanglaDigits(data.installment.installment_no)} তম</span>
                  </div>
                  <div className="flex justify-between">
                    <span>মাধ্যম:</span>
                    <span className="uppercase">{data.installment.payment_method}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold pt-1 border-t border-dotted border-black mt-1">
                    <span>জমাকৃত টাকা:</span>
                    <span>{formatBDT(data.installment.amount)}</span>
                  </div>
                </div>
              )}

              {data.loan && (
                <div className="space-y-1 border-b border-dashed border-black pb-2.5 mb-3 text-[11px]">
                  <div className="flex justify-between">
                    <span>মোট পরিশোধযোগ্য:</span>
                    <span>{formatBDT(data.loan.total_payable)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>মোট আদায়:</span>
                    <span>{formatBDT(data.loan.paid_amount)}</span>
                  </div>
                  <div className="flex justify-between font-bold">
                    <span>অবশিষ্ট বকেয়া:</span>
                    <span>{formatBDT(remaining)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>কিস্তি অগ্রগতি:</span>
                    <span>
                      {toBanglaDigits(data.loan.paid_installments)} / {toBanglaDigits(data.loan.total_installments)}
                    </span>
                  </div>
                </div>
              )}

              {/* Thermal Seals */}
              {(showPaidDueSeal || showAutoSeal) && (
                <div className="flex items-center justify-center gap-3 py-2 border-b border-dashed border-black mb-2.5">
                  {showPaidDueSeal && data.loan && (
                    <PaidDueSeal
                      status={isLoanFullyPaid ? 'paid' : data.installment ? 'partial' : 'due'}
                      dueAmount={remaining}
                      monochrome
                      angled={false}
                    />
                  )}
                  {showAutoSeal && (
                    <SurjodoyAutoSeal
                      refCode={data.loan?.loan_code || data.member.member_no}
                      monochrome
                      size="sm"
                    />
                  )}
                </div>
              )}

              <div className="text-center text-[10px] space-y-1">
                {data.installment?.collected_by && (
                  <div className="font-sans">আদায়কারী: {data.installment.collected_by}</div>
                )}
                <div className="pt-1 font-sans">ধন্যবাদ! নিয়মিত কিস্তি পরিশোধ করুন।</div>
                <div className="break-all text-[9px] text-slate-600">{trackUrl}</div>
              </div>
            </div>
          ) : mode === 'a4' ? (
            <div
              id="print-surface"
              className="print-a4 w-full bg-white text-slate-900 p-8 border border-slate-200 space-y-6"
            >
              {/* A4 Header */}
              <div className="flex items-start justify-between border-b-2 border-[#0B5D38] pb-5">
                <div>
                  <img
                    src="/assets/aistudio/logo-horizontal-color_0a22b5ab.svg"
                    alt="সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প"
                    className="h-12 object-contain mb-2"
                  />
                  <p className="text-xs text-slate-600">নতুন দিনের স্বপ্ন, আপনার পাশে আমরা · বন্দর, নারায়ণগঞ্জ-১৪০০</p>
                </div>
                <div className="flex items-start gap-4">
                  {showPaidDueSeal && data.loan && (
                    <PaidDueSeal
                      status={isLoanFullyPaid ? 'paid' : 'due'}
                      dueAmount={remaining}
                    />
                  )}
                  <div className="text-right text-xs text-slate-600 space-y-0.5">
                    <div className="text-sm font-bold text-slate-900">গ্রাহক হিসাব ও কিস্তি স্টেটমেন্ট</div>
                    <div>প্রিন্টের তারিখ: {formatBanglaDate(new Date().toISOString())}</div>
                    <div className="font-mono font-semibold">সদস্য নং: {data.member.member_no}</div>
                  </div>
                </div>
              </div>

              {/* Member Info Grid with Photo */}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                <AvatarImg src={data.member.photo_url} name={data.member.name} sizeClass="w-16 h-16" />
                <div className="flex-1 grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <div className="text-slate-500">গ্রাহকের নাম</div>
                    <div className="font-semibold text-slate-900 mt-0.5">{data.member.name}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">মোবাইল নম্বর</div>
                    <div className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                      {toBanglaDigits(data.member.phone)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">পেশা</div>
                    <div className="font-medium text-slate-900 mt-0.5">{data.member.occupation || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">ঠিকানা</div>
                    <div className="font-medium text-slate-900 mt-0.5">{data.member.address || '—'}</div>
                  </div>
                </div>
              </div>

              {/* Loan Summary */}
              {data.loan && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border border-slate-200 rounded-lg p-4 text-xs">
                  <div>
                    <div className="text-slate-500">ঋণ কোড ও আসল</div>
                    <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                      {data.loan.loan_code} · {formatBDT(data.loan.principal_amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">মোট পরিশোধযোগ্য</div>
                    <div className="font-semibold text-slate-900 mt-0.5 font-mono tabular-nums">
                      {formatBDT(data.loan.total_payable)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">
                      মোট আদায় ({toBanglaDigits(data.loan.paid_installments)}/{toBanglaDigits(data.loan.total_installments)})
                    </div>
                    <div className="font-semibold text-[#0B5D38] mt-0.5 font-mono tabular-nums">
                      {formatBDT(data.loan.paid_amount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">অবশিষ্ট বকেয়া</div>
                    <div className="font-semibold text-orange-700 mt-0.5 font-mono tabular-nums">
                      {formatBDT(remaining)}
                    </div>
                  </div>
                </div>
              )}

              {/* Installments Table */}
              <div>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">কিস্তি লেনদেন বিবরণী</h4>
                <table className="w-full text-xs border-collapse border border-slate-200">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700">
                      <th className="border border-slate-200 px-3 py-2 text-left">রসিদ নং</th>
                      <th className="border border-slate-200 px-3 py-2 text-left">তারিখ</th>
                      <th className="border border-slate-200 px-3 py-2 text-left">কিস্তি</th>
                      <th className="border border-slate-200 px-3 py-2 text-left">মাধ্যম</th>
                      <th className="border border-slate-200 px-3 py-2 text-right">পরিমাণ</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.allInstallments && data.allInstallments.length > 0
                      ? data.allInstallments
                      : data.installment
                      ? [data.installment]
                      : []
                    ).map((ins, i) => (
                      <tr key={i} className="border-b border-slate-200">
                        <td className="border border-slate-200 px-3 py-2 font-mono">{ins.receipt_no}</td>
                        <td className="border border-slate-200 px-3 py-2">{formatBanglaDate(ins.paid_at)}</td>
                        <td className="border border-slate-200 px-3 py-2">{toBanglaDigits(ins.installment_no)} তম</td>
                        <td className="border border-slate-200 px-3 py-2 uppercase">{ins.payment_method}</td>
                        <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums font-semibold">
                          {formatBDT(ins.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex items-end justify-between pt-6 text-xs text-slate-500 border-t border-slate-200">
                <div className="space-y-1">
                  <div>অনলাইন ট্র্যাকিং: {trackUrl}</div>
                  <div>সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প · স্বয়ংক্রিয় রসিদ</div>
                </div>
                <div className="flex items-end gap-5">
                  {showAutoSeal && (
                    <SurjodoyAutoSeal refCode={data.loan?.loan_code || data.member.member_no} size="md" />
                  )}
                  <div className="text-right pb-2">
                    <div className="border-t border-slate-400 w-36 pt-1 text-slate-700 font-medium">অনুমোদিত স্বাক্ষর</div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* MODE 3: FULL A-TO-Z CUSTOMER PROFILE & LOAN PASSBOOK */
            <div
              id="print-surface"
              className="print-a4 w-full bg-white text-slate-900 p-8 border border-slate-200 space-y-6"
            >
              <div className="flex items-start justify-between border-b-2 border-[#0B5D38] pb-5">
                <div>
                  <img
                    src="/assets/aistudio/logo-horizontal-color_0a22b5ab.svg"
                    alt="সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প"
                    className="h-12 object-contain mb-1.5"
                  />
                  <div className="text-xs text-slate-600">গ্রাহক পূর্ণাঙ্গ প্রোফাইল ও ঋণ পাসবুক · বন্দর, নারায়ণগঞ্জ-১৪০০</div>
                </div>
                <div className="flex items-center gap-3">
                  {showPaidDueSeal && (
                    <PaidDueSeal
                      status={totalPassbookDue <= 0 ? 'paid' : 'due'}
                      dueAmount={totalPassbookDue}
                    />
                  )}
                  <div className="text-right text-xs text-slate-600">
                    <div className="font-bold text-slate-900">সদস্য নং: {data.member.member_no}</div>
                    <div>তারিখ: {formatBanglaDate(new Date().toISOString())}</div>
                  </div>
                </div>
              </div>

              {/* Member Full Dossier */}
              <div className="flex flex-col sm:flex-row gap-5 p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <AvatarImg src={data.member.photo_url} name={data.member.name} sizeClass="w-20 h-20" />
                <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div>
                    <div className="text-slate-500">গ্রাহকের নাম</div>
                    <div className="font-bold text-sm text-slate-900">{data.member.name}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">পিতা / স্বামী</div>
                    <div className="font-medium text-slate-800">{data.member.father_or_husband || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">মোবাইল নম্বর</div>
                    <div className="font-mono font-semibold text-slate-900">{toBanglaDigits(data.member.phone)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">NID নম্বর</div>
                    <div className="font-mono text-slate-800">
                      {data.member.nid ? toBanglaDigits(data.member.nid) : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">পেশা</div>
                    <div className="font-medium text-slate-800">{data.member.occupation || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">ঠিকানা ও যোগদান</div>
                    <div className="font-medium text-slate-800">
                      {data.member.address || '—'}
                      {data.member.joined_at ? ` · ${formatBanglaDate(data.member.joined_at)}` : ''}
                    </div>
                  </div>
                </div>
              </div>

              {/* Lifetime Summary Row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-slate-500">মোট গৃহীত ঋণ</div>
                  <div className="font-mono font-bold text-base text-slate-900 mt-0.5">
                    {toBanglaDigits(loansForPassbook.length)}টি
                  </div>
                </div>
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-slate-500">সর্বমোট আসল / প্রদেয়</div>
                  <div className="font-mono font-bold text-sm text-slate-900 mt-0.5">
                    {formatBDT(totalPassbookPrincipal)} / {formatBDT(totalPassbookPayable)}
                  </div>
                </div>
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-slate-500">সর্বমোট পরিশোধিত</div>
                  <div className="font-mono font-bold text-base text-[#0B5D38] mt-0.5">
                    {formatBDT(totalPassbookPaid)}
                  </div>
                </div>
                <div className="p-3 border border-slate-200 rounded-lg">
                  <div className="text-slate-500">সর্বমোট অবশিষ্ট বকেয়া</div>
                  <div className="font-mono font-bold text-base text-orange-700 mt-0.5">
                    {formatBDT(totalPassbookDue)}
                  </div>
                </div>
              </div>

              {/* All Loans Breakdown Table */}
              <div>
                <h4 className="text-sm font-bold text-slate-900 mb-2">সকল ঋণের সারসংক্ষেপ</h4>
                <table className="w-full text-xs border-collapse border border-slate-200">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="border border-slate-200 px-3 py-2 text-left">ঋণ কোড</th>
                      <th className="border border-slate-200 px-3 py-2 text-left">তারিখ</th>
                      <th className="border border-slate-200 px-3 py-2 text-right">আসল</th>
                      <th className="border border-slate-200 px-3 py-2 text-right">মোট প্রদেয়</th>
                      <th className="border border-slate-200 px-3 py-2 text-right">আদায়</th>
                      <th className="border border-slate-200 px-3 py-2 text-right">বকেয়া</th>
                      <th className="border border-slate-200 px-3 py-2 text-center">অবস্থা (সীল)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loansForPassbook.map((l) => {
                      const dueAmt = Math.max(0, l.total_payable - l.paid_amount);
                      const closed = dueAmt <= 0 || l.status === 'closed';
                      return (
                        <tr key={l.loan_code}>
                          <td className="border border-slate-200 px-3 py-2 font-mono font-bold">{l.loan_code}</td>
                          <td className="border border-slate-200 px-3 py-2">
                            {l.start_date ? formatBanglaDate(l.start_date) : '—'}
                          </td>
                          <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums">
                            {formatBDT(l.principal_amount)}
                          </td>
                          <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums">
                            {formatBDT(l.total_payable)}
                          </td>
                          <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#0B5D38]">
                            {formatBDT(l.paid_amount)}
                          </td>
                          <td className="border border-slate-200 px-3 py-2 text-right font-mono tabular-nums font-semibold text-orange-700">
                            {formatBDT(dueAmt)}
                          </td>
                          <td className="border border-slate-200 px-3 py-2 text-center">
                            {showPaidDueSeal ? (
                              <PaidDueSeal status={closed ? 'paid' : 'due'} dueAmount={dueAmt} compact angled={false} />
                            ) : (
                              <span>{closed ? 'পরিশোধিত' : 'চলমান'}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Complete Installment Ledger */}
              {data.allInstallments && data.allInstallments.length > 0 && (
                <div>
                  <h4 className="text-sm font-bold text-slate-900 mb-2">
                    কিস্তি আদায় লেজার ({toBanglaDigits(data.allInstallments.length)}টি)
                  </h4>
                  <table className="w-full text-xs border-collapse border border-slate-200">
                    <thead className="bg-slate-100">
                      <tr>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-left">রসিদ</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-left">ঋণ কোড</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-left">তারিখ</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-left">কিস্তি</th>
                        <th className="border border-slate-200 px-2.5 py-1.5 text-right">পরিমাণ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.allInstallments.map((ins, i) => (
                        <tr key={ins.id || i}>
                          <td className="border border-slate-200 px-2.5 py-1.5 font-mono">{ins.receipt_no}</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 font-mono">{ins.loan_code || '—'}</td>
                          <td className="border border-slate-200 px-2.5 py-1.5">{formatBanglaDate(ins.paid_at)}</td>
                          <td className="border border-slate-200 px-2.5 py-1.5">{toBanglaDigits(ins.installment_no)} তম</td>
                          <td className="border border-slate-200 px-2.5 py-1.5 text-right font-mono tabular-nums font-semibold">
                            {formatBDT(ins.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex items-end justify-between pt-6 text-xs text-slate-500 border-t border-slate-200">
                <div className="space-y-1">
                  <div>অনলাইন প্রোফাইল ও ট্র্যাকিং: {trackUrl}</div>
                  <div>সকল হিসাব সূর্যোদয় ক্ষুদ্রঋণ প্রকল্পের ডিজিটাল রেজিস্টার হতে স্বয়ংক্রিয়ভাবে প্রস্তুত।</div>
                </div>
                <div className="flex items-end gap-6">
                  {showAutoSeal && <SurjodoyAutoSeal refCode={data.member.member_no} size="md" />}
                  <div className="text-right pb-2">
                    <div className="border-t border-slate-400 w-36 pt-1 text-slate-700 font-medium">অনুমোদিত স্বাক্ষর</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
