import * as pdfjsLib from 'pdfjs-dist';
import { convertBijoyToUnicode, isLikelyBijoyText, normalizeBanglaDigits } from './bijoy';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface ParsedLedgerRow {
  memberNo: string;
  name: string;
  phone: string;
  address: string;
  principalAmount: number;
  totalPayable: number;
  paidAmount: number;
  totalInstallments: number;
  paidInstallments: number;
  frequency: 'weekly' | 'monthly' | 'daily';
}

export async function extractTextFromPdfFile(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const pageLines: string[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rows = new Map<number, Array<{ x: number; text: string }>>();

    for (const item of content.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const y = Math.round(item.transform[5] / 4) * 4;
      const x = item.transform[4];
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push({ x, text: item.str });
    }

    const sortedYs = Array.from(rows.keys()).sort((a, b) => b - a);
    for (const y of sortedYs) {
      const cells = rows.get(y)!.sort((a, b) => a.x - b.x).map((c) => c.text.trim());
      pageLines.push(cells.join(' | '));
    }
  }

  return pageLines.join('\n');
}

export function parseLedgerTextToRows(rawText: string, forceBijoyConversion = false): {
  convertedText: string;
  bijoyDetected: boolean;
  rows: ParsedLedgerRow[];
} {
  const bijoyDetected = forceBijoyConversion || isLikelyBijoyText(rawText);
  const convertedText = bijoyDetected ? convertBijoyToUnicode(rawText) : rawText;

  const lines = convertedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 3);

  const rows: ParsedLedgerRow[] = [];
  let autoSeq = 1007;

  for (const line of lines) {
    // Skip obvious header lines
    if (/(নাম|সদস্য|কিস্তি|মোট|Name|Member|Phone)/i.test(line) && !/\d{4,}/.test(normalizeBanglaDigits(line))) {
      continue;
    }

    const parts = line
      .split(/\s*\|\s*|\t+|,|;/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length < 2) continue;

    const normalizedParts = parts.map((p) => normalizeBanglaDigits(p));

    // Heuristic extraction: find phone (11 digits starting 01), memberNo (e.g. SRJ-1001 or M-101), name (non-numeric), amounts
    let phone = '';
    let memberNo = '';
    let name = '';
    let address = '';
    const numbers: number[] = [];

    for (let i = 0; i < parts.length; i++) {
      const orig = parts[i];
      const norm = normalizedParts[i];

      if (!phone && /^(\+?88)?01[3-9]\d{8}$/.test(norm.replace(/[-\s]/g, ''))) {
        phone = norm.replace(/[-\s]/g, '').replace(/^\+?88/, '');
      } else if (!memberNo && /^[A-Za-z]{1,5}[-/]?\d{2,6}$/.test(norm)) {
        memberNo = norm.toUpperCase();
      } else if (/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(norm.replace(/[৳\s]/g, ''))) {
        const val = Number(norm.replace(/[৳,\s]/g, ''));
        if (!Number.isNaN(val)) numbers.push(val);
      } else if (!name && orig.length >= 2) {
        name = orig;
      } else if (name && !address && orig.length >= 2) {
        address = orig;
      }
    }

    if (!name) continue;
    if (!memberNo) {
      memberNo = `SRJ-${autoSeq++}`;
    }

    const principalAmount = numbers[0] || 20000;
    const totalPayable = numbers[1] && numbers[1] >= principalAmount ? numbers[1] : Math.round(principalAmount * 1.12);
    const paidAmount = numbers[2] ?? 0;
    const totalInstallments = numbers[3] && numbers[3] <= 200 ? numbers[3] : 40;
    const paidInstallments =
      numbers[4] !== undefined && numbers[4] <= totalInstallments
        ? numbers[4]
        : Math.min(totalInstallments, Math.round((paidAmount / totalPayable) * totalInstallments));

    rows.push({
      memberNo,
      name,
      phone: phone || '01700000000',
      address,
      principalAmount,
      totalPayable,
      paidAmount,
      totalInstallments,
      paidInstallments,
      frequency: 'weekly',
    });
  }

  return { convertedText, bijoyDetected, rows };
}
