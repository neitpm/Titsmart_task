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
