const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const resolveProjectCode = (
  idOrCode: string | null | undefined,
  projects: Array<{ id: string; code: string }>
): string | undefined => {
  const raw = String(idOrCode ?? '').trim();
  if (!raw) return undefined;
  const found = projects.find(p => p.id === raw || p.code === raw);
  if (found) return found.code;
  if (UUID_RE.test(raw)) return undefined;
  return raw;
};
