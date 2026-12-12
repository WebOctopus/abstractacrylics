// Small helpers for reading HTML form posts.

export function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === 'string' ? v.trim() : '';
}

export function optStr(fd: FormData, key: string): string | null {
  const v = str(fd, key);
  return v === '' ? null : v;
}

export function optInt(fd: FormData, key: string): number | null {
  const v = str(fd, key);
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function optNum(fd: FormData, key: string): number | null {
  const v = str(fd, key);
  if (v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function bool(fd: FormData, key: string): boolean {
  return fd.get(key) === 'on' || fd.get(key) === 'true';
}

/** "£12.50", "12.5", "12" -> 1250 pence. Blank -> null. Invalid -> NaN. */
export function poundsToPence(input: string): number | null {
  const s = input.replace(/[£,\s]/g, '');
  if (s === '') return null;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

export function penceToPounds(p: number | null | undefined): string {
  if (p === null || p === undefined) return '';
  return (p / 100).toFixed(2);
}

export function formatGBP(p: number | null | undefined): string {
  if (p === null || p === undefined) return '—';
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(p / 100);
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function redirect(location: string) {
  return new Response(null, { status: 303, headers: { Location: location } });
}

export function withMsg(path: string, key: 'saved' | 'error', msg: string) {
  const u = new URL(path, 'http://x');
  u.searchParams.set(key, msg);
  return u.pathname + u.search;
}
