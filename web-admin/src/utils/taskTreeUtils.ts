import { Task } from '../types';

export const toRoman = (num: number): string => {
  if (num <= 0) return 'I';
  const lookup: [string, number][] = [
    ['M', 1000], ['CM', 900], ['D', 500], ['CD', 400],
    ['C', 100], ['XC', 90], ['L', 50], ['XL', 40],
    ['X', 10], ['IX', 9], ['V', 5], ['IV', 4], ['I', 1]
  ];
  let roman = '';
  let n = num;
  for (const [letter, value] of lookup) {
    while (n >= value) {
      roman += letter;
      n -= value;
    }
  }
  return roman;
};

export const fromRoman = (roman: string): number => {
  const values: Record<string, number> = {
    I: 1,
    V: 5,
    X: 10,
    L: 50,
    C: 100,
    D: 500,
    M: 1000,
  };

  return roman
    .toUpperCase()
    .split('')
    .reduce((total, char, index, chars) => {
      const value = values[char] || 0;
      const nextValue = values[chars[index + 1]] || 0;
      return total + (value < nextValue ? -value : value);
    }, 0);
};

export const extractLeadingRomanNumber = (text: string): number | null => {
  const match = text.trim().match(/^([IVXLCDM]+)(?:[\s.)-]|$)/i);
  if (!match) return null;

  const roman = match[1].toUpperCase();
  // Standalone single letters C, D, L, M are alphabetical section letters (e.g. section C, D), not Roman numerals 100, 500, 50, 1000
  if (/^[CDLM]$/.test(roman)) {
    return null;
  }
  return toRoman(fromRoman(roman)) === roman ? fromRoman(roman) : null;
};

const sttSortParts = (value?: string) => {
  const text = String(value || '').trim();
  if (!text) return [Number.POSITIVE_INFINITY];
  const parts = text.match(/\d+/g)?.map((part) => Number.parseInt(part, 10)) || [];
  return parts.length ? parts : [Number.POSITIVE_INFINITY];
};

export const compareTaskStt = (a?: string, b?: string) => {
  const textA = String(a || '').trim();
  const textB = String(b || '').trim();
  
  const romanA = extractLeadingRomanNumber(textA);
  const romanB = extractLeadingRomanNumber(textB);

  // Check if standard Roman numeral section header (I, II, III, IV, V, VI, VII, VIII, IX, X... up to XX)
  const romanPattern = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i;
  const isRomanHeadingA = romanPattern.test(textA);
  const isRomanHeadingB = romanPattern.test(textB);

  // Single/Double Letter headers (A, B, C, D, E, AA, BB) get priority if not Roman heading (I, II, III...)
  const isLetterA = /^[A-Z]{1,2}$/i.test(textA) && !isRomanHeadingA;
  const isLetterB = /^[A-Z]{1,2}$/i.test(textB) && !isRomanHeadingB;

  if (isLetterA && isLetterB) return textA.localeCompare(textB, 'en', { sensitivity: 'base' });
  if (isLetterA && !isLetterB) return -1;
  if (!isLetterA && isLetterB) return 1;

  // 1. If both are valid Roman numerals, compare their numerical value (III=3 < XI=11)
  if (romanA !== null && romanB !== null) {
    if (romanA !== romanB) return romanA - romanB;
  } else if (romanA !== null && romanB === null) {
    return -1;
  } else if (romanA === null && romanB !== null) {
    return 1;
  }

  const left = sttSortParts(textA);
  const right = sttSortParts(textB);
  const max = Math.max(left.length, right.length);
  for (let index = 0; index < max; index += 1) {
    const leftValue = left[index] ?? 0;
    const rightValue = right[index] ?? 0;
    if (leftValue !== rightValue) return leftValue - rightValue;
  }
  return textA.localeCompare(textB, 'vi', { numeric: true, sensitivity: 'base' });
};

/**
 * Chuẩn hóa hiển thị tiêu đề Đầu mục / Hạng mục:
 * Nếu trong chuỗi name đã chứa sẵn tiền tố STT (ví dụ "5 - ACCESS TOKEN" hoặc "5. ACCESS TOKEN")
 * thì không nối thêm `${stt} - ` lần nữa để tránh trùng lặp "5 - 5 - ACCESS TOKEN".
 */
export const formatSectionTitle = (stt?: string, name?: string): string => {
  const cleanName = String(name || '').trim();
  const cleanStt = String(stt || '').trim();
  if (!cleanStt) return cleanName;
  if (!cleanName) return cleanStt;

  // Regex kiểm tra xem cleanName đã bắt đầu bằng cleanStt chưa
  // Ví dụ cleanStt = "5", cleanName = "5 - ACCESS TOKEN..." hoặc "5. ACCESS TOKEN" hoặc "5 ACCESS TOKEN"
  const escapedStt = cleanStt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const leadingSttRegex = new RegExp(`^${escapedStt}\\s*([\\.\\-\\:]\\s*|\\s+)`, 'i');
  if (leadingSttRegex.test(cleanName)) {
    // Tên đã có tiền tố STT rồi -> bỏ qua không nối thêm
    return cleanName;
  }

  return `${cleanStt} - ${cleanName}`;
};

/**
 * Loại bỏ tiền tố STT bị lặp ở đầu tên đầu mục khi bảng đã có cột STT riêng.
 * Ví dụ: stt="A", name="A - HỆ THỐNG PCCC" -> "HỆ THỐNG PCCC".
 */
export const stripSectionSttPrefix = (stt?: string, name?: string): string => {
  const cleanName = String(name || '').trim();
  const cleanStt = String(stt || '').trim();
  if (!cleanStt || !cleanName) return cleanName;

  const escapedStt = cleanStt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const leadingSttRegex = new RegExp(`^${escapedStt}\\s*[\\.\\-\\:]\\s*`, 'i');
  const stripped = cleanName.replace(leadingSttRegex, '').trim();
  return stripped || cleanName;
};
