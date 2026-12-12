const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });

/** 3500 -> "£35.00" */
export function formatPence(pence: number | null | undefined): string {
  if (pence == null) return '';
  return gbp.format(pence / 100);
}

export function formatSize(w?: number | null, h?: number | null, d?: number | null): string {
  if (!w || !h) return '';
  return d ? `${w} x ${h} x ${d} cm` : `${w} x ${h} cm`;
}
