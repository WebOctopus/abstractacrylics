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

/** Whole or half inches for a cm measurement: 76.2 -> "30". */
const inches = (cm: number) => String(Math.round((cm / 2.54) * 2) / 2);

/** Size with both units: "60 x 90 cm (23.5 x 35.5 in)". Empty if width or height is missing. */
export function formatSizeBoth(w?: number | null, h?: number | null): string {
  if (!w || !h) return '';
  return `${formatSize(w, h)} (${inches(w)} x ${inches(h)} in)`;
}

/** "Portrait", "Landscape" or "Square" (within 3%). Empty if the size is unknown. */
export function orientation(w?: number | null, h?: number | null): string {
  if (!w || !h) return '';
  if (Math.abs(w - h) / Math.max(w, h) <= 0.03) return 'Square';
  return w > h ? 'Landscape' : 'Portrait';
}
