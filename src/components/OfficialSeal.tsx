import { formatBDT, formatBanglaDate } from '../lib/bijoy';

interface SurjodoySealProps {
  dateText?: string;
  refCode?: string;
  monochrome?: boolean;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function SurjodoyAutoSeal({
  dateText,
  refCode,
  monochrome = false,
  size = 'md',
  className = '',
}: SurjodoySealProps) {
  const stroke = monochrome ? '#0F172A' : '#0B5D38';
  const accent = monochrome ? '#0F172A' : '#C25E00';
  const dim = size === 'sm' ? 'w-20 h-20' : size === 'lg' ? 'w-32 h-32' : 'w-24 h-24';
  const displayDate = dateText || formatBanglaDate(new Date().toISOString());

  return (
    <div
      className={`inline-flex flex-col items-center justify-center select-none -rotate-6 ${dim} ${className}`}
      title="সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প — অনুমোদিত ডিজিটাল সীল"
    >
      <svg viewBox="0 0 160 160" className="w-full h-full overflow-visible">
        <defs>
          <path id="surjodoy-top-arc" d="M 24,80 A 56,56 0 1,1 136,80" />
          <path id="surjodoy-bottom-arc" d="M 134,86 A 54,54 0 1,1 26,86" />
        </defs>

        {/* Outer Stamp Rings */}
        <circle cx="80" cy="80" r="74" fill="none" stroke={stroke} strokeWidth="2.5" />
        <circle cx="80" cy="80" r="68" fill="none" stroke={stroke} strokeWidth="1" strokeDasharray="3 2" />
        <circle cx="80" cy="80" r="42" fill="none" stroke={stroke} strokeWidth="1.2" />

        {/* Curved Top & Bottom Institutional Text */}
        <text
          fill={stroke}
          fontSize="11.5"
          fontWeight="700"
          letterSpacing="0.8"
          textAnchor="middle"
        >
          <textPath href="#surjodoy-top-arc" startOffset="50%">
            ★ সূর্যোদয় ক্ষুদ্রঋণ প্রকল্প ★
          </textPath>
        </text>
        <text
          fill={stroke}
          fontSize="9.8"
          fontWeight="600"
          letterSpacing="0.5"
          textAnchor="middle"
        >
          <textPath href="#surjodoy-bottom-arc" startOffset="50%">
            বন্দর · নারায়ণগঞ্জ-১৪১০
          </textPath>
        </text>

        {/* Center Rising Sun Emblem */}
        <path
          d="M64 74 A16 16 0 0 1 96 74"
          fill="none"
          stroke={accent}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <line x1="80" y1="50" x2="80" y2="55" stroke={accent} strokeWidth="2" strokeLinecap="round" />
        <line x1="65" y1="56" x2="68.5" y2="60" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        <line x1="95" y1="56" x2="91.5" y2="60" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        <line x1="56" y1="74" x2="104" y2="74" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" />

        {/* Inner Verification Text */}
        <text x="80" y="88" textAnchor="middle" fill={stroke} fontSize="10" fontWeight="800">
          অনুমোদিত
        </text>
        <text x="80" y="100" textAnchor="middle" fill={stroke} fontSize="7.4" fontWeight="600">
          {refCode ? refCode : 'অটো ডিজিটাল সীল'}
        </text>
        <text x="80" y="110" textAnchor="middle" fill={accent} fontSize="6.8" fontWeight="700">
          {displayDate}
        </text>
      </svg>
    </div>
  );
}

interface PaidDueSealProps {
  status: 'paid' | 'due' | 'partial';
  dueAmount?: number;
  label?: string;
  monochrome?: boolean;
  compact?: boolean;
  angled?: boolean;
  className?: string;
}

export function PaidDueSeal({
  status,
  dueAmount,
  label,
  monochrome = false,
  compact = false,
  angled = true,
  className = '',
}: PaidDueSealProps) {
  const isPaid = status === 'paid';
  const isPartial = status === 'partial';

  const colorClasses = monochrome
    ? 'border-black text-black bg-white'
    : isPaid
    ? 'border-[#0B5D38] text-[#0B5D38] bg-emerald-50/70'
    : isPartial
    ? 'border-sky-700 text-sky-800 bg-sky-50/70'
    : 'border-red-700 text-red-700 bg-red-50/70';

  const mainTitle =
    label || (isPaid ? 'PAID · পরিশোধিত' : isPartial ? 'কিস্তি জমা · PAID' : 'DUE · বকেয়া');

  if (compact) {
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-extrabold tracking-wide border-2 border-double rounded uppercase whitespace-nowrap ${colorClasses} ${className}`}
      >
        <span>{mainTitle}</span>
        {!isPaid && typeof dueAmount === 'number' && dueAmount > 0 && (
          <span className="font-mono tabular-nums">({formatBDT(dueAmount)})</span>
        )}
      </span>
    );
  }

  return (
    <div
      className={`inline-flex flex-col items-center justify-center px-3.5 py-1.5 border-[3px] border-double rounded-md select-none ${
        angled ? '-rotate-3' : ''
      } ${colorClasses} ${className}`}
    >
      <span className="text-xs font-extrabold tracking-wider uppercase leading-tight">{mainTitle}</span>
      {!isPaid && typeof dueAmount === 'number' && dueAmount > 0 ? (
        <span className="text-[10px] font-mono tabular-nums font-bold mt-0.5">
          বকেয়া: {formatBDT(dueAmount)}
        </span>
      ) : (
        <span className="text-[9px] font-semibold opacity-85 mt-0.5">সূর্যোদয় ভেরিফায়েড</span>
      )}
    </div>
  );
}
