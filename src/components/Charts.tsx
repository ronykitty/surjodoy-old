import { useState } from 'react';
import { formatBDT, toBanglaDigits } from '../lib/bijoy';
import { InvestorRecord } from '../types';

interface CashflowPoint {
  month: string;
  collected: number;
  disbursed: number;
}

export function CashflowChart({ data }: { data: CashflowPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const safeData = data.length > 0 ? data : [{ month: 'চলতি মাস', collected: 0, disbursed: 0 }];
  const maxVal = Math.max(10000, ...safeData.flatMap((d) => [d.collected, d.disbursed]));

  // Smooth cumulative or net collection curve normalized cleanly inside chart height
  const chartW = 600;
  const chartH = 180;
  const stepX = safeData.length > 1 ? chartW / safeData.length : chartW;
  const curvePoints = safeData.map((pt, i) => {
    const x = i * stepX + stepX / 2;
    const y = chartH - Math.max(6, Math.round((pt.collected / maxVal) * (chartH - 12)));
    return { x, y, pt };
  });
  const polylinePts = curvePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPts =
    curvePoints.length > 0
      ? `0,${chartH} ${polylinePts} ${chartW},${chartH}`
      : '';

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h3 className="text-base font-bold text-slate-900">মাসিক ঋণ বিতরণ ও কিস্তি আদায় প্রবাহ</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            সর্বশেষ {toBanglaDigits(safeData.length)} মাসের নগদ আদায় ও বিতরণের তুলনামূলক চিত্র (টাকায়)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D38]" />
            কিস্তি আদায়
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F58220]" />
            ঋণ বিতরণ
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 bg-[#0284C7] rounded-full" />
            আদায়ের ধারা
          </span>
        </div>
      </div>

      <div className="relative h-60 flex items-end gap-2 sm:gap-3 pt-8 pb-2 pl-16 border-b border-slate-200">
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <div
            key={ratio}
            className="absolute left-0 right-0 border-t border-dashed border-slate-200/90 pointer-events-none flex items-center"
            style={{ bottom: `${ratio * 184 + 8}px` }}
          >
            <span className="text-[10px] font-mono tabular-nums text-slate-400 bg-white pr-2 -mt-0.5 w-16 text-right">
              {formatBDT(Math.round(maxVal * ratio))}
            </span>
          </div>
        ))}

        {/* Smooth SVG Area + Trend Line Overlay */}
        {safeData.length > 1 && (
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            preserveAspectRatio="none"
            className="absolute left-16 right-0 bottom-2 h-[180px] w-[calc(100%-4rem)] pointer-events-none z-10 overflow-visible"
          >
            <defs>
              <linearGradient id="surjodoy-collect-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0284C7" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#0284C7" stopOpacity="0" />
              </linearGradient>
            </defs>
            {areaPts && <polygon points={areaPts} fill="url(#surjodoy-collect-grad)" />}
            <polyline
              fill="none"
              stroke="#0284C7"
              strokeWidth="2.2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePts}
            />
          </svg>
        )}

        {safeData.map((point, idx) => {
          const collectedH = point.collected > 0 ? Math.max(8, Math.round((point.collected / maxVal) * 180)) : 3;
          const disbursedH = point.disbursed > 0 ? Math.max(8, Math.round((point.disbursed / maxVal) * 180)) : 3;
          const net = point.collected - point.disbursed;
          const isHovered = hoverIdx === idx;

          return (
            <div
              key={`${point.month}-${idx}`}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="relative flex-1 flex flex-col items-center justify-end h-full group cursor-pointer z-20"
            >
              {isHovered && (
                <div className="absolute -top-4 z-30 bg-slate-900 text-white text-xs rounded-lg px-3 py-2 shadow-lg whitespace-nowrap pointer-events-none">
                  <div className="font-semibold mb-1 text-slate-200">{point.month}</div>
                  <div className="font-mono tabular-nums text-emerald-300">আদায়: {formatBDT(point.collected)}</div>
                  <div className="font-mono tabular-nums text-orange-300">বিতরণ: {formatBDT(point.disbursed)}</div>
                  <div className="font-mono tabular-nums text-sky-300 border-t border-slate-700 mt-1 pt-1">
                    নিট: {net >= 0 ? '+' : '-'}
                    {formatBDT(Math.abs(net))}
                  </div>
                </div>
              )}

              <div className="flex items-end gap-1 z-10">
                <div
                  className={`w-2.5 sm:w-4 rounded-t transition-colors duration-150 ${
                    isHovered ? 'bg-[#074227]' : 'bg-[#0B5D38]'
                  }`}
                  style={{ height: `${collectedH}px` }}
                />
                <div
                  className={`w-2.5 sm:w-4 rounded-t transition-colors duration-150 ${
                    isHovered ? 'bg-orange-600' : 'bg-[#F58220]'
                  }`}
                  style={{ height: `${disbursedH}px` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-1 pl-16 pt-2.5">
        {safeData.map((point, idx) => (
          <div
            key={`${point.month}-lbl-${idx}`}
            className={`flex-1 text-center text-[10px] sm:text-[11px] truncate ${
              hoverIdx === idx ? 'font-bold text-slate-900' : 'text-slate-600'
            }`}
          >
            {point.month}
          </div>
        ))}
      </div>
    </div>
  );
}

export function PortfolioDonutChart({
  activeLoans,
  closedLoans,
  overdueLoans,
}: {
  activeLoans: number;
  closedLoans: number;
  overdueLoans: number;
}) {
  const [hoveredSlice, setHoveredSlice] = useState<'active' | 'closed' | 'overdue' | null>(null);
  const total = Math.max(1, activeLoans + closedLoans + overdueLoans);
  const r = 46;
  const circ = 2 * Math.PI * r;

  const activeLen = (activeLoans / total) * circ;
  const closedLen = (closedLoans / total) * circ;
  const overdueLen = (overdueLoans / total) * circ;

  const regularPct = Math.round(((activeLoans + closedLoans) / total) * 100);
  const centerValue =
    hoveredSlice === 'active'
      ? Math.round((activeLoans / total) * 100)
      : hoveredSlice === 'closed'
      ? Math.round((closedLoans / total) * 100)
      : hoveredSlice === 'overdue'
      ? Math.round((overdueLoans / total) * 100)
      : regularPct;
  const centerLabel =
    hoveredSlice === 'active'
      ? 'চলমান ঋণ'
      : hoveredSlice === 'closed'
      ? 'পরিশোধিত'
      : hoveredSlice === 'overdue'
      ? 'বকেয়া / বিলম্ব'
      : 'নিয়মিত হার';

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
          <circle cx="60" cy="60" r={r} fill="none" stroke="#E2E8F0" strokeWidth="14" />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#0B5D38"
            strokeWidth={hoveredSlice === 'active' ? '17' : '14'}
            strokeDasharray={`${activeLen} ${circ}`}
            strokeDashoffset={0}
            className="transition-all duration-150 cursor-pointer"
            onMouseEnter={() => setHoveredSlice('active')}
            onMouseLeave={() => setHoveredSlice(null)}
          />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#0284C7"
            strokeWidth={hoveredSlice === 'closed' ? '17' : '14'}
            strokeDasharray={`${closedLen} ${circ}`}
            strokeDashoffset={-activeLen}
            className="transition-all duration-150 cursor-pointer"
            onMouseEnter={() => setHoveredSlice('closed')}
            onMouseLeave={() => setHoveredSlice(null)}
          />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#DC2626"
            strokeWidth={hoveredSlice === 'overdue' ? '17' : '14'}
            strokeDasharray={`${overdueLen} ${circ}`}
            strokeDashoffset={-(activeLen + closedLen)}
            className="transition-all duration-150 cursor-pointer"
            onMouseEnter={() => setHoveredSlice('overdue')}
            onMouseLeave={() => setHoveredSlice(null)}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
            {toBanglaDigits(centerValue)}%
          </span>
          <span className="text-[11px] text-slate-500">{centerLabel}</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5 text-xs">
        <div
          onMouseEnter={() => setHoveredSlice('active')}
          onMouseLeave={() => setHoveredSlice(null)}
          className="flex items-center justify-between py-2 px-2 rounded-lg hover:bg-slate-50 border-b border-slate-100 cursor-pointer"
        >
          <span className="flex items-center gap-2 text-slate-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D38]" />
            চলমান ঋণ
          </span>
          <span className="font-mono tabular-nums font-bold text-slate-900">
            {toBanglaDigits(activeLoans)}টি ({toBanglaDigits(Math.round((activeLoans / total) * 100))}%)
          </span>
        </div>
        <div
          onMouseEnter={() => setHoveredSlice('closed')}
          onMouseLeave={() => setHoveredSlice(null)}
          className="flex items-center justify-between py-2 px-2 rounded-lg hover:bg-slate-50 border-b border-slate-100 cursor-pointer"
        >
          <span className="flex items-center gap-2 text-slate-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-600" />
            পরিশোধিত ঋণ (PAID)
          </span>
          <span className="font-mono tabular-nums font-bold text-sky-700">
            {toBanglaDigits(closedLoans)}টি ({toBanglaDigits(Math.round((closedLoans / total) * 100))}%)
          </span>
        </div>
        <div
          onMouseEnter={() => setHoveredSlice('overdue')}
          onMouseLeave={() => setHoveredSlice(null)}
          className="flex items-center justify-between py-2 px-2 rounded-lg hover:bg-slate-50 cursor-pointer"
        >
          <span className="flex items-center gap-2 text-slate-700 font-medium">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-600" />
            বকেয়া / বিলম্বিত
          </span>
          <span className="font-mono tabular-nums font-bold text-red-700">
            {toBanglaDigits(overdueLoans)}টি ({toBanglaDigits(Math.round((overdueLoans / total) * 100))}%)
          </span>
        </div>
      </div>
    </div>
  );
}

export function FundUtilizationChart({
  totalCapital,
  totalDisbursed,
  totalPayable,
  totalCollected,
  totalDue,
  currentBalance,
}: {
  totalCapital: number;
  totalDisbursed: number;
  totalPayable: number;
  totalCollected: number;
  totalDue: number;
  currentBalance: number;
}) {
  const maxVal = Math.max(100000, totalPayable, totalDisbursed, totalCollected, totalCapital);
  const recoveryPct = totalPayable > 0 ? Math.round((totalCollected / totalPayable) * 100) : 0;

  const rows = [
    { label: 'মোট পুঁজি তহবিল (মূলধন + সঞ্চয়)', amount: totalCapital, color: 'bg-slate-800', note: 'তহবিল ভিত্তি' },
    { label: 'মোট ঋণ বিতরণ (আসল)', amount: totalDisbursed, color: 'bg-[#0284C7]', note: 'মাঠে প্রদত্ত' },
    { label: 'মুনাফাসহ মোট প্রদেয় পাওনা', amount: totalPayable, color: 'bg-slate-500', note: '২০% সার্ভিস চার্জসহ' },
    { label: 'মোট কিস্তি আদায়', amount: totalCollected, color: 'bg-[#0B5D38]', note: `${toBanglaDigits(recoveryPct)}% আদায়` },
    { label: 'মাঠে অবশিষ্ট বকেয়া (DUE)', amount: totalDue, color: 'bg-[#F58220]', note: 'প্রাপ্য কিস্তি' },
    { label: 'হাতে নগদ স্থিতি', amount: currentBalance, color: 'bg-emerald-600', note: 'বর্তমান ব্যালেন্স' },
  ];

  return (
    <div className="space-y-3">
      {rows.map((row) => {
        const pct = Math.max(2, Math.min(100, Math.round((Math.max(0, row.amount) / maxVal) * 100)));
        return (
          <div key={row.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="text-slate-700 font-medium truncate">
                {row.label} <span className="text-[10px] text-slate-400">· {row.note}</span>
              </div>
              <div className="font-mono tabular-nums font-bold text-slate-900 shrink-0">
                {formatBDT(row.amount)}
              </div>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div className={`h-full rounded-full ${row.color}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function FounderCapitalBarChart({ investors }: { investors: InvestorRecord[] }) {
  const maxCapital = Math.max(100000, ...investors.map((i) => Number(i.invested_amount || 0)));

  return (
    <div className="space-y-3.5">
      {investors.map((inv) => {
        const init = Number(inv.initial_capital || 0);
        const sav = Number(inv.monthly_savings || 0);
        const total = Number(inv.invested_amount || 0);
        const initPct = Math.round((init / maxCapital) * 100);
        const savPct = Math.round((sav / maxCapital) * 100);
        return (
          <div key={inv.id} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <div className="font-semibold text-slate-800 truncate">
                {inv.full_name}{' '}
                <span className="font-mono text-[11px] font-normal text-slate-500">
                  ({toBanglaDigits(inv.share_percent)}%)
                </span>
              </div>
              <div className="font-mono tabular-nums font-bold text-slate-900 shrink-0">
                {formatBDT(total)}
              </div>
            </div>
            <div className="h-2.5 w-full bg-slate-100 rounded-full overflow-hidden flex">
              <div
                className="h-full bg-[#0B5D38]"
                style={{ width: `${Math.min(100, initPct)}%` }}
                title={`প্রাথমিক মূলধন: ${formatBDT(init)}`}
              />
              <div
                className="h-full bg-[#F58220]"
                style={{ width: `${Math.min(100 - initPct, savPct)}%` }}
                title={`মাসিক সঞ্চয়: ${formatBDT(sav)}`}
              />
            </div>
          </div>
        );
      })}
      <div className="flex items-center gap-4 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D38]" />
          প্রাথমিক মূলধন
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm bg-[#F58220]" />
          মাসিক সঞ্চয়
        </span>
      </div>
    </div>
  );
}
