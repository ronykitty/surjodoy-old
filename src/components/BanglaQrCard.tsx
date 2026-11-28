import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode } from 'lucide-react';
import { toBanglaDigits } from '../lib/bijoy';

interface BanglaQrCardProps {
  merchantId?: string;
  customQrImageUrl?: string;
  amount?: number;
  memberNo?: string;
  loanCode?: string;
  merchantName?: string;
}

export function BanglaQrCard({
  merchantId = 'SURJODOY-BD-1400',
  customQrImageUrl = '',
  amount,
  memberNo,
  loanCode,
  merchantName = 'সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প',
}: BanglaQrCardProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  // Standards-style Bangla QR payload containing project merchant ID & optional member/amount reference
  const payload = useMemo(() => {
    const cleanMerchant = (merchantId || 'SURJODOY-BD-1400').trim();
    const parts = [
      'BANGLAQR',
      `MERCHANT:${cleanMerchant}`,
      `NAME:SURJODOY MICROCREDIT`,
      'CITY:BANDAR,NARAYANGANJ-1400',
      'CURRENCY:BDT',
    ];
    if (memberNo) parts.push(`REF:${memberNo}`);
    if (loanCode) parts.push(`LOAN:${loanCode}`);
    if (amount && amount > 0) parts.push(`AMT:${Math.round(amount)}`);
    return parts.join('|');
  }, [merchantId, memberNo, loanCode, amount]);

  useEffect(() => {
    let active = true;
    if (customQrImageUrl) {
      setQrDataUrl(customQrImageUrl);
      return;
    }
    QRCode.toDataURL(payload, {
      width: 240,
      margin: 2,
      color: {
        dark: '#0B5D38',
        light: '#FFFFFF',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [payload, customQrImageUrl]);

  const handleCopy = () => {
    navigator.clipboard.writeText(merchantId || 'SURJODOY-BD-1400');
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `surjodoy-bangla-qr-${memberNo || 'merchant'}.png`;
    a.click();
  };

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#0B5D38] text-white flex items-center justify-center shrink-0">
            <QrCode className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900">বাংলা কিউআর (Bangla QR)</div>
            <div className="text-[11px] text-slate-600">{merchantName} · বন্দর, নারায়ণগঞ্জ-১৪০০</div>
          </div>
        </div>
        {amount && amount > 0 ? (
          <span className="font-mono tabular-nums text-xs font-bold text-[#0B5D38]">
            ৳{toBanglaDigits(Math.round(amount).toLocaleString('en-IN'))}
          </span>
        ) : null}
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-3.5 bg-white border border-emerald-200/80 rounded-xl p-3">
        <div className="w-36 h-36 rounded-lg border border-slate-200 bg-white flex items-center justify-center p-1.5 shrink-0 overflow-hidden">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="সূর্যোদয় বাংলা কিউআর কোড"
              className="w-full h-full object-contain"
            />
          ) : (
            <div className="text-[11px] text-slate-400 text-center">QR তৈরি হচ্ছে...</div>
          )}
        </div>

        <div className="flex-1 w-full space-y-2 text-xs text-slate-700">
          <p className="leading-relaxed">
            যেকোনো ব্যাংক অ্যাপ, বিকাশ, নগদ, রকেট বা বাংলা কিউআর সমর্থিত অ্যাপ থেকে স্ক্যান করে পেমেন্ট করুন এবং নিচে TrxID জমা দিন।
          </p>
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-mono text-[11px]">
            <span className="truncate">মার্চেন্ট: {merchantId || 'SURJODOY-BD-1400'}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-[#0B5D38] font-semibold shrink-0 hover:underline"
            >
              {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
              {copied ? 'কপি হয়েছে' : 'কপি'}
            </button>
          </div>
          {qrDataUrl && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
            >
              <Download className="w-3.5 h-3.5" />
              QR কোড ডাউনলোড
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
