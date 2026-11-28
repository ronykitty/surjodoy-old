const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toBanglaDigits(value: string | number): string {
  return String(value).replace(/\d/g, (d) => BANGLA_DIGITS[Number(d)] || d);
}

export function formatBDT(amount: number | string | undefined | null): string {
  const num = Number(amount || 0);
  const formatted = Math.round(num).toLocaleString('en-IN');
  return `৳${toBanglaDigits(formatted)}`;
}

export function formatBanglaDate(dateInput: string | undefined | null): string {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return toBanglaDigits(dateInput);
  const months = [
    'জানুয়ারি',
    'ফেব্রুয়ারি',
    'মার্চ',
    'এপ্রিল',
    'মে',
    'জুন',
    'জুলাই',
    'আগস্ট',
    'সেপ্টেম্বর',
    'অক্টোবর',
    'নভেম্বর',
    'ডিসেম্বর',
  ];
  return `${toBanglaDigits(d.getDate())} ${months[d.getMonth()]} ${toBanglaDigits(d.getFullYear())}`;
}

export function normalizeBanglaDigits(str: string): string {
  const map: Record<string, string> = {
    '০': '0',
    '১': '1',
    '২': '2',
    '৩': '3',
    '৪': '4',
    '৫': '5',
    '৬': '6',
    '৭': '7',
    '৮': '8',
    '৯': '9',
  };
  return str.replace(/[০-৯]/g, (c) => map[c] ?? c);
}

// Bijoy ANSI (SutonnyMJ) to Unicode Bangla Conversion Map
const BIJOY_CHAR_MAP: Array<[string, string]> = [
  ['Av', 'আ'],
  ['A', 'অ'],
  ['B', 'ই'],
  ['C', 'ঈ'],
  ['D', 'উ'],
  ['E', 'ঊ'],
  ['F', 'ঋ'],
  ['G', 'এ'],
  ['H', 'ঐ'],
  ['I', 'ও'],
  ['J', 'ঔ'],
  ['K', 'ক'],
  ['L', 'খ'],
  ['M', 'গ'],
  ['N', 'ঘ'],
  ['O', 'ঙ'],
  ['P', 'চ'],
  ['Q', 'ছ'],
  ['R', 'জ'],
  ['S', 'ঝ'],
  ['T', 'ঞ'],
  ['U', 'ট'],
  ['V', 'ঠ'],
  ['W', 'ড'],
  ['X', 'ঢ'],
  ['Y', 'ণ'],
  ['Z', 'ত'],
  ['_', 'থ'],
  ['`', 'দ'],
  ['a', 'ধ'],
  ['b', 'ন'],
  ['c', 'প'],
  ['d', 'ফ'],
  ['e', 'ব'],
  ['f', 'ভ'],
  ['g', 'ম'],
  ['h', 'য'],
  ['i', 'র'],
  ['j', 'ল'],
  ['k', 'শ'],
  ['l', 'ষ'],
  ['m', 'স'],
  ['n', 'হ'],
  ['o', 'ড়'],
  ['p', 'ঢ়'],
  ['q', 'য়'],
  ['r', 'ৎ'],
  ['s', 'ং'],
  ['t', 'ঃ'],
  ['u', 'ঁ'],
  ['v', 'া'],
  ['w', 'ি'],
  ['x', 'ী'],
  ['y', 'ু'],
  ['~', 'ূ'],
  ['„', 'ৃ'],
  ['†', 'ে'],
  ['‡', 'ে'],
  ['‰', 'ৈ'],
  ['Š', 'ৌ'],
  ['‹', '্ক'],
  ['Œ', '্ক'],
  ['•', '্ত'],
  ['–', '্ত'],
  ['—', '্ত'],
  ['™', '্ত'],
  ['š', 'ন্দ'],
  ['›', 'ন্ধ'],
  ['œ', 'ন্ন'],
  ['Ÿ', '্ব'],
  ['¡', '্ম'],
  ['¢', '্ম'],
  ['£', '্ল'],
  ['¤', '্ল'],
  ['¥', '্য'],
  ['¦', '্র'],
  ['§', '্র'],
  ['¨', '্ল'],
  ['©', 'র্'],
  ['ª', '্র'],
  ['«', '্র'],
  ['¬', '্ল'],
  ['®', '্র'],
  ['¯', '্র'],
  ['°', 'ক্ক'],
  ['±', 'ক্ট'],
  ['²', 'ক্ত'],
  ['³', 'ক্র'],
  ['´', 'ক্ষ'],
  ['µ', 'ক্ষ'],
  ['¶', 'ক্ষ'],
  ['·', 'ক্স'],
  ['¸', 'গ্ধ'],
  ['¹', 'ঙ্গ'],
  ['º', 'ঙ্ক'],
  ['»', 'চ্চ'],
  ['¼', 'চ্ছ'],
  ['½', 'জ্জ'],
  ['¾', 'জ্ঞ'],
  ['¿', 'ঞ্চ'],
  ['À', 'ঞ্জ'],
  ['Á', 'ট্ট'],
  ['Â', 'ড্ড'],
  ['Ã', 'ণ্ট'],
  ['Ä', 'ণ্ঠ'],
  ['Å', 'ণ্ড'],
  ['Æ', 'ত্ত'],
  ['Ç', 'ত্থ'],
  ['È', 'ত্র'],
  ['É', 'দ্দ'],
  ['Ê', 'দ্ধ'],
  ['Ë', 'দ্ব'],
  ['Ì', 'দ্ম'],
  ['Í', 'ন্ত'],
  ['Î', 'ন্থ'],
  ['Ï', 'ন্দ'],
  ['Ð', 'ন্ধ'],
  ['Ñ', 'ন্ন'],
  ['Ò', 'ন্ম'],
  ['Ó', 'প্প'],
  ['Ô', 'প্ত'],
  ['Õ', 'প্স'],
  ['Ö', 'ব্দ'],
  ['×', 'ব্ধ'],
  ['Ø', 'ব্ব'],
  ['Ù', 'ভ্র'],
  ['Ú', 'ম্প'],
  ['Û', 'ম্ব'],
  ['Ü', 'ম্ভ'],
  ['Ý', 'ম্ম'],
  ['Þ', 'ল্ক'],
  ['ß', 'ল্ট'],
  ['à', 'ল্ড'],
  ['á', 'ল্প'],
  ['â', 'ল্ম'],
  ['ã', 'শ্চ'],
  ['ä', 'ষ্ট'],
  ['å', 'ষ্ঠ'],
  ['æ', 'ষ্ণ'],
  ['ç', 'ষ্ফ'],
  ['è', 'স্ক'],
  ['é', 'স্ট'],
  ['ê', 'স্ত'],
  ['ë', 'স্থ'],
  ['ì', 'স্ন'],
  ['í', 'স্প'],
  ['î', 'স্ফ'],
  ['ï', 'স্ব'],
  ['ð', 'স্ম'],
  ['ñ', 'হ্ম'],
  ['ò', 'হ্ব'],
  ['ó', 'হ্ল'],
  ['ô', '্র'],
  ['õ', '্র'],
  ['ö', '্র'],
  ['÷', '্র'],
  ['ø', '্র'],
  ['ù', '্র'],
  ['ú', '্র'],
  ['û', '্র'],
  ['ü', '্র'],
  ['ý', '্র'],
  ['þ', '্র'],
  ['ÿ', '্র'],
  ['|', '।'],
  ['0', '০'],
  ['1', '১'],
  ['2', '২'],
  ['3', '৩'],
  ['4', '৪'],
  ['5', '৫'],
  ['6', '৬'],
  ['7', '৭'],
  ['8', '৮'],
  ['9', '৯'],
];

export function isLikelyBijoyText(input: string): boolean {
  if (!input) return false;
  // Contains SutonnyMJ signature characters or common Bijoy month/word tokens without Unicode Bangla
  if (/\b(Rvbyqvwi|Rvby\s*26|Ryb|RyjvB|AvjAvwgb|Avwgi|Avey|kwid|kvn|KvPcyi|KvPucyi|Avwg|evsjv|Kz`ª|wK¯—|KwgwU|myh©‡`q)\b/.test(input)) {
    return true;
  }
  const hasUnicodeBangla = /[\u0980-\u09FF]/.test(input);
  if (hasUnicodeBangla) return false;
  return /[†‡‰Š‹Œ•–—™š›œŸ¡¢£¤¥¦§¨©ª«¬®¯°±²³´µ¶¸¹º»¼½¾¿ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖ×ØÙÚÛÜÝÞßàáâãäåæçèéêëìíîïðñòóôõö÷øùúûüýþÿ]/.test(
    input
  );
}

export function convertBijoyToUnicode(input: string): string {
  if (!input) return '';
  let text = input
    .replace(/Rvbyqvwi/g, 'জানুয়ারি')
    .replace(/Rvby\s*26/g, 'জানু ২৬')
    .replace(/\bRyb\b/g, 'জুন')
    .replace(/\bRyjvB\b/g, 'জুলাই')
    .replace(/Avey\s+mvC`/g, 'আবু সাঈদ')
    .replace(/\bAvey\b/g, 'আবু')
    .replace(/AvjAvwgb/g, 'আলআমিন')
    .replace(/Avwgi/g, 'আমির')
    .replace(/\bkwid\b/g, 'শরিফ')
    .replace(/kvn\s+Rvjvj/g, 'শাহ জালাল')
    .replace(/370\s+Kwc\s+eB/g, '৩৭০ কপি বই')
    .replace(/KvPucyi/g, 'কাঁচপুর')
    .replace(/KvPcyi/g, 'কাঁচপুর');

  // If the entire string is already clean Unicode Bangla after known fixes, avoid altering numbers like "20K"
  if (/[\u0980-\u09FF]/.test(text) && !/[†‡‰Š‹Œ•–—™š›œŸ¡¢£¤¥¦§¨©ª«¬®¯°±²³´µ¶¸¹º»¼½¾¿À-ÿ`]/.test(text)) {
    return text;
  }

  // Common Bijoy multi-character ligatures first
  const multiMap: Array<[string, string]> = [
    ['Av', 'আ'],
    ['†v', 'ো'],
    ['‡v', 'ো'],
    ['†Š', 'ৌ'],
    ['‡Š', 'ৌ'],
    ['&', '্'],
  ];

  for (const [b, u] of multiMap) {
    text = text.split(b).join(u);
  }

  for (const [b, u] of BIJOY_CHAR_MAP) {
    if (b.length > 1) {
      text = text.split(b).join(u);
    }
  }

  // Single-char replacements
  const singleLookup = new Map<string, string>(
    BIJOY_CHAR_MAP.filter(([k]) => k.length === 1)
  );

  let out = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += singleLookup.get(ch) ?? ch;
  }

  // Reorder pre-base vowel signs (ি, ে, ৈ) that appear before conjuncts or consonants in Bijoy
  out = out.replace(/([িেৈ])([ক-হড়ঢ়য়ৎ](?:্[ক-হড়ঢ়য়ৎ])*)/g, '$2$1');
  // Reorder ে + consonant(+conjunct) + া => consonant + ো
  out = out.replace(/ে([ক-হড়ঢ়য়](?:্[ক-হড়ঢ়য়])*)া/g, '$1ো');
  // Reorder ে + consonant(+conjunct) + ৗ => consonant + ৌ
  out = out.replace(/ে([ক-হড়ঢ়য়](?:্[ক-হড়ঢ়য়])*)ৗ/g, '$1ৌ');

  return out;
}
