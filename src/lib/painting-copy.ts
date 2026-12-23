/**
 * Painting descriptions.
 *
 * The admin "Description" box holds everything the product page says about a
 * painting, as plain text:
 *   - ordinary paragraphs, separated by a blank line
 *   - lines starting with "- " become the "Why you'll love it" list
 *   - "Colours: ..." and "Style: ..." lines go into the details table
 */
import { STARTER_COPY } from '../data/starter-copy';

export interface PaintingCopy {
  paragraphs: string[];
  highlights: string[];
  colours: string | null;
  style: string | null;
}

/** The saved description, or the starter wording if the painting has none yet. */
export function descriptionFor(a: { slug: string; description: string | null }): string {
  return a.description?.trim() || STARTER_COPY[a.slug] || '';
}

export function parseDescription(text: string): PaintingCopy {
  const copy: PaintingCopy = { paragraphs: [], highlights: [], colours: null, style: null };
  let para: string[] = [];
  const flush = () => {
    if (para.length) copy.paragraphs.push(para.join(' '));
    para = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const bullet = line.match(/^[-•*]\s+(.+)$/);
    const fact = line.match(/^(colou?rs|style)\s*:\s*(.+)$/i);
    if (!line) flush();
    else if (bullet) {
      flush();
      copy.highlights.push(bullet[1]);
    } else if (fact) {
      flush();
      if (fact[1].toLowerCase() === 'style') copy.style = fact[2];
      else copy.colours = fact[2];
    } else para.push(line);
  }
  flush();
  return copy;
}

/** Shorten to a search-result description without cutting a word in half. */
export function summarise(text: string, max = 155): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,.;:]+$/, '')}…`;
}
