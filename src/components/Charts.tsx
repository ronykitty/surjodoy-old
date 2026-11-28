import { useState } from 'react';
import { formatBDT, toBanglaDigits } from '../lib/bijoy';

interface CashflowPoint {
  month: string;
  collected: number;
  disbursed: number;
}

export function CashflowChart({ data }: { data: CashflowPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const maxVal = Math.max(10000, ...data.flatMap((d) => [d.collected, d.disbursed]));

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <h3 className="text-base font-semibold text-slate-900">মাসিক ঋণ বিতরণ ও কিস্তি আদায়</h3>
          <p className="text-xs text-slate-500 mt-0.5">সর্বশেষ ৬ মাসের নগদ প্রবাহ তুলনা (টাকায়)</p>
        </div>
        <div className="flex items-center gap-5 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D38]" />
            কিস্তি আদায়
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#F58220]" />
            ঋণ বিতরণ
          </span>
        </div>
      </div>

      <div className="relative h-56 flex items-end gap-3 sm:gap-5 pt-6 pb-2 border-b border-slate-200">
        {/* Horizontal grid lines */}
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <div
            key={ratio}
            className="absolute left-0 right-0 border-t border-dashed border-slate-200/80 pointer-events-none flex items-center"
            style={{ bottom: `${ratio * 180 + 8}px` }}
          >
            <span className="text-[10px] font-mono tabular-nums text-slate-400 -mt-4 bg-white pr-1.5">
              {formatBDT(Math.round(maxVal * ratio))}
            </span>
          </div>
        ))}

        {data.map((point, idx) => {
          const collectedH = Math.max(8, Math.round((point.collected / maxVal) * 170));
          const disbursedH = Math.max(8, Math.round((point.disbursed / maxVal) * 170));
          const isHovered = hoverIdx === idx;

          return (
            <div
              key={point.month}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className="relative flex-1 flex flex-col items-center justify-end h-full group cursor-pointer"
            >
              {isHovered && (
                <div className="absolute -top-2 z-20 bg-slate-900 text-white text-xs rounded-lg px-2.5 py-1.5 shadow-lg whitespace-nowrap pointer-events-none">
                  <div className="font-semibold mb-0.5">{point.month}</div>
                  <div className="font-mono tabular-nums text-emerald-300">আদায়: {formatBDT(point.collected)}</div>
                  <div className="font-mono tabular-nums text-orange-300">বিতরণ: {formatBDT(point.disbursed)}</div>
                </div>
              )}

              <div className="flex items-end gap-1.5 z-10">
                <div
                  className="w-4 sm:w-6 rounded-t bg-[#0B5D38] transition-all duration-200 group-hover:opacity-90"
                  style={{ height: `${collectedH}px` }}
                />
                <div
                  className="w-4 sm:w-6 rounded-t bg-[#F58220] transition-all duration-200 group-hover:opacity-90"
                  style={{ height: `${disbursedH}px` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between gap-2 pt-2.5">
        {data.map((point) => (
          <div key={point.month} className="flex-1 text-center text-[11px] text-slate-600 truncate">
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
  const total = Math.max(1, activeLoans + closedLoans + overdueLoans);
  const r = 46;
  const circ = 2 * Math.PI * r;

  const activeLen = (activeLoans / total) * circ;
  const closedLen = (closedLoans / total) * circ;
  const overdueLen = (overdueLoans / total) * circ;

  const recoveryPct = Math.round(((activeLoans + closedLoans) / total) * 100);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 120 120" className="w-full h-full -rotate-90">
          <circle cx="60" cy="60" r={r} fill="none" stroke="#E2E8F0" strokeWidth="14" />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#0B5D38"
            strokeWidth="14"
            strokeDasharray={`${activeLen} ${circ}`}
            strokeDashoffset={0}
          />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#0284C7"
            strokeWidth="14"
            strokeDasharray={`${closedLen} ${circ}`}
            strokeDashoffset={-activeLen}
          />
          <circle
            cx="60"
            cy="60"
            r={r}
            fill="none"
            stroke="#DC2626"
            strokeWidth="14"
            strokeDasharray={`${overdueLen} ${circ}`}
            strokeDashoffset={-(activeLen + closedLen)}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xl font-bold font-mono tabular-nums text-slate-900">
            {toBanglaDigits(recoveryPct)}%
          </span>
          <span className="text-[11px] text-slate-500">নিয়মিত হার</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2.5 text-sm">
        <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
          <span className="flex items-center gap-2 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#0B5D38]" />
            চলমান ঋণ
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">{toBanglaDigits(activeLoans)}টি</span>
        </div>
        <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
          <span className="flex items-center gap-2 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-sm bg-sky-600" />
            পরিশোধিত ঋণ
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-900">{toBanglaDigits(closedLoans)}টি</span>
        </div>
        <div className="flex items-center justify-between py-1.5">
          <span className="flex items-center gap-2 text-slate-700">
            <span className="w-2.5 h-2.5 rounded-sm bg-red-600" />
            বকেয়া / বিলম্বিত
          </span>
          <span className="font-mono tabular-nums font-semibold text-red-700">{toBanglaDigits(overdueLoans)}টি</span>
        </div>
      </div>
    </div>
  );
}
