/**
 * Shared STT hierarchy helper:
 * Chữ (A, B...) / PHẦN -> Số La Mã (I, II...) -> Số (1, 2...) -> Số có dấu chấm (1.1, 1.1.1...)
 * Nếu không có Chữ/PHẦN thì Số La Mã tự động làm cấp 1 (Root).
 */

const ROMAN_REGEX = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i;

export function isRomanStt(stt: string): boolean {
  return ROMAN_REGEX.test(stt.trim());
}

export function isLetterStt(stt: string): boolean {
  const s = stt.trim();
  return !isRomanStt(s) && /^[A-Z]{1,2}$/i.test(s);
}

export function isPartStt(stt: string, name = ''): boolean {
  return stt.trim().toUpperCase().startsWith('PHẦN') || name.trim().toUpperCase().startsWith('PHẦN ');
}

export interface SttTreeItem {
  id: string;
  stt?: string;
  name?: string;
  isSection?: boolean;
}

/**
 * Computes `parentId` for a flat ordered list of items using the
 * A -> Roman -> 1 -> 1.1 -> ... hierarchy rule.
 */
export function assignHierarchyParents<T extends SttTreeItem>(
  items: T[]
): Array<T & { parentId?: string; depth: number }> {
  const hasLetterMain = items.some((it) => {
    const s = (it.stt || '').trim();
    return isLetterStt(s) || isPartStt(s, it.name || '');
  });

  const sttIdMap = new Map<string, string>();
  items.forEach((it) => {
    const s = (it.stt || '').trim();
    if (s) sttIdMap.set(s, it.id);
  });

  let currentMainId: string | undefined;
  let currentSubId: string | undefined;

  const result: Array<T & { parentId?: string; depth: number }> = [];
  const depthMap = new Map<string, number>();

  for (const item of items) {
    const sttVal = (item.stt || '').trim();
    const isRoman = isRomanStt(sttVal);
    const isLetter = isLetterStt(sttVal);
    const isPart = isPartStt(sttVal, item.name || '');

    let parentId: string | undefined;

    if (item.isSection) {
      const isMain = isLetter || isPart || (!hasLetterMain && isRoman);
      if (isMain) {
        currentMainId = item.id;
        currentSubId = undefined;
        parentId = undefined;
      } else {
        let foundDotted = false;
        if (sttVal.includes('.')) {
          const parts = sttVal.split('.');
          parts.pop();
          const pStt = parts.join('.');
          if (sttIdMap.has(pStt)) {
            parentId = sttIdMap.get(pStt);
            foundDotted = true;
          }
        }
        if (!foundDotted) {
          parentId = isRoman ? currentMainId : (currentSubId || currentMainId);
        }
        currentSubId = item.id;
      }
    } else {
      let foundDotted = false;
      if (sttVal.includes('.')) {
        const parts = sttVal.split('.');
        parts.pop();
        const pStt = parts.join('.');
        if (sttIdMap.has(pStt)) {
          parentId = sttIdMap.get(pStt);
          foundDotted = true;
        }
      }
      if (!foundDotted) {
        parentId = currentSubId || currentMainId;
      }
    }

    const depth = parentId ? (depthMap.get(parentId) ?? 0) + 1 : 0;
    depthMap.set(item.id, depth);
    result.push({ ...item, parentId, depth });
  }

  return result;
}
