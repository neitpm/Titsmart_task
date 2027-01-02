export interface FieldValidationRule {
  label: string;
  valid: boolean;
}

export interface MissingFieldsResult {
  canSubmit: boolean;
  missingLabels: string[];
  summaryText: string;
}

export function isNonEmptyString(val: unknown): boolean {
  return String(val ?? '').trim().length > 0;
}

export function isPositiveNumber(val: unknown): boolean {
  if (val === null || val === undefined || val === '') return false;
  const num = Number(val);
  return Number.isFinite(num) && num > 0;
}

export function getMissingFields(rules: FieldValidationRule[]): MissingFieldsResult {
  const missingLabels = rules.filter((r) => !r.valid).map((r) => r.label);
  return {
    canSubmit: missingLabels.length === 0,
    missingLabels,
    summaryText: missingLabels.length > 0 ? `Thiếu: ${missingLabels.join(', ')}` : '',
  };
}

/**
 * Chuyển đổi thông báo lỗi kỹ thuật từ Postgres / PostgREST / Supabase sang tiếng Việt dễ hiểu.
 */
export function translateDbError(
  err: unknown,
  fallback = 'Đã xảy ra lỗi. Vui lòng thử lại.'
): string {
  const anyErr = err as any;
  const code = String(anyErr?.code || anyErr?.error?.code || '').trim();
  const rawMsg = String(
    anyErr?.message || anyErr?.error?.message || anyErr?.details || (typeof err === 'string' ? err : '')
  ).trim();
  const lower = rawMsg.toLowerCase();

  if (code === '23505' || lower.includes('duplicate key') || lower.includes('unique constraint')) {
    if (lower.includes('email') || lower.includes('uq_engineers_email_lower')) {
      return 'Email này đã được sử dụng cho tài khoản khác. Vui lòng kiểm tra lại.';
    }
    if (lower.includes('username')) {
      return 'Tên đăng nhập đã tồn tại trong hệ thống.';
    }
    return 'Dữ liệu bị trùng lặp trên hệ thống. Vui lòng kiểm tra lại.';
  }

  if (
    code === '42501' ||
    lower.includes('permission denied') ||
    lower.includes('row-level security')
  ) {
    return 'Bạn không có quyền thực hiện thay đổi này hoặc phiên đăng nhập đã hết hạn.';
  }

  if (code === '23503' || lower.includes('foreign key constraint')) {
    return 'Dữ liệu liên kết không hợp lệ hoặc đã bị xóa.';
  }

  if (code === '22P02' || lower.includes('invalid input syntax')) {
    return 'Định dạng dữ liệu hoặc ngày tháng không hợp lệ.';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('timeout')
  ) {
    return 'Lỗi kết nối mạng tới máy chủ. Vui lòng thử lại sau.';
  }

  if (rawMsg && !/^(pgrst|sqlstate|error:\s*\d{5})/i.test(rawMsg)) {
    return rawMsg;
  }

  return fallback;
}
