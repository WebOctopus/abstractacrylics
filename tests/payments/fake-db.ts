// Minimal in-memory stand-in for the parts of supabase-js the payment code uses.
type Row = Record<string, any>;
type Filter = (r: Row) => boolean;

function parseOr(expr: string): Filter {
  const terms: string[] = [];
  let depth = 0, cur = '';
  for (const ch of expr) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { terms.push(cur); cur = ''; } else cur += ch;
  }
  terms.push(cur);
  const fs = terms.map((t): Filter => {
    if (t.startsWith('and(')) {
      const inner = t.slice(4, -1);
      const parts = parseOrTerms(inner).map(parseTerm);
      return (r) => parts.every((p) => p(r));
    }
    return parseTerm(t);
  });
  return (r) => fs.some((f) => f(r));
}
function parseOrTerms(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch; }
  out.push(cur); return out;
}
function parseTerm(t: string): Filter {
  const [col, op, ...rest] = t.split('.');
  const val = rest.join('.');
  if (op === 'eq') return (r) => String(r[col]) === val;
  if (op === 'lt') return (r) => r[col] != null && String(r[col]) < val;
  throw new Error(`unsupported op ${op}`);
}

export class FakeDb {
  tables: Record<string, Row[]> = { orders: [], order_items: [], artworks: [], stripe_events: [], print_variants: [], print_sizes: [], shipping_rates: [] };
  failInsertInto: string | null = null;

  from(table: string) {
    return new Query(this, table);
  }
}

class Query implements PromiseLike<any> {
  private filters: Filter[] = [];
  private op: 'select' | 'insert' | 'update' = 'select';
  private payload: any;
  private hasOr = false;
  private selectCols = '*';
  private single: 'one' | 'maybe' | null = null;
  constructor(private db: FakeDb, private table: string) {}

  select(cols = '*') {
    // The real API fails here: it applies the or() filter again to the returned rows.
    if (this.op === 'update' && this.hasOr) throw new Error('update().or().select() does not work in PostgREST; use { count: "exact" }');
    this.selectCols = cols;
    return this;
  }
  insert(p: any) { this.op = 'insert'; this.payload = p; return this; }
  update(p: any, _opts?: { count: 'exact' }) { this.op = 'update'; this.payload = p; return this; }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this; }
  neq(c: string, v: any) { this.filters.push((r) => r[c] !== v); return this; }
  in(c: string, vs: any[]) { this.filters.push((r) => vs.includes(r[c])); return this; }
  or(expr: string) { this.hasOr = true; this.filters.push(parseOr(expr)); return this; }
  order() { return this; }
  limit() { return this; }
  maybeSingle() { this.single = 'maybe'; return this; }
  single_() { this.single = 'one'; return this; }

  private embed(r: Row): Row {
    if (this.selectCols.includes('order_items(')) {
      return { ...r, order_items: this.db.tables.order_items.filter((i) => i.order_id === r.id) };
    }
    return { ...r };
  }

  private run(): { data: any; error: any; count?: number } {
    const rows = this.db.tables[this.table];
    if (this.op === 'insert') {
      if (this.db.failInsertInto === this.table) return { data: null, error: { message: 'insert failed' } };
      const list = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((p: Row) => ({
        id: p.id ?? crypto.randomUUID(),
        ...(this.table === 'orders' ? { order_number: 'AA-TEST', created_at: new Date().toISOString(), stripe_checkout_session_id: null, needs_review: false } : {}),
        ...p,
      }));
      for (const r of list) {
        if (this.table === 'stripe_events' && rows.some((x) => x.id === r.id)) return { data: null, error: { code: '23505' } };
      }
      rows.push(...list);
      return { data: list.map((r: Row) => this.embed(r)), error: null };
    }
    const matched = rows.filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') for (const r of matched) Object.assign(r, Object.fromEntries(Object.entries(this.payload).filter(([, v]) => v !== undefined)));
    const data = matched.map((r) => this.embed(r));
    if (this.single) return { data: data[0] ?? null, error: null };
    return { data, error: null, count: data.length };
  }

  then<T1 = any, T2 = never>(ok?: ((v: any) => T1 | PromiseLike<T1>) | null, bad?: ((e: any) => T2 | PromiseLike<T2>) | null) {
    return Promise.resolve(this.run()).then(ok, bad);
  }
}
