import { describe, expect, it } from 'vitest';
import { STARTER_COPY } from '../../src/data/starter-copy';
import { descriptionFor, parseDescription, summarise } from '../../src/lib/painting-copy';
import { formatSizeBoth, orientation } from '../../src/lib/format';

describe('parseDescription', () => {
  it('splits paragraphs, highlights and facts, with Windows line endings from the admin form', () => {
    expect(parseDescription('One\r\nstill one.\r\n\r\nTwo.\r\n\r\n- Bright\r\n- Bold\r\n\r\nColors: Red, blue\r\nstyle: Pour')).toEqual({
      paragraphs: ['One still one.', 'Two.'],
      highlights: ['Bright', 'Bold'],
      colours: 'Red, blue',
      style: 'Pour',
    });
  });
  it('treats plain text as paragraphs only', () => {
    expect(parseDescription('Just words - with a dash.')).toEqual({
      paragraphs: ['Just words - with a dash.'], highlights: [], colours: null, style: null,
    });
    expect(parseDescription('').paragraphs).toEqual([]);
  });
});

describe('descriptionFor', () => {
  it('prefers the saved description over the starter wording', () => {
    expect(descriptionFor({ slug: 'teal-vortex', description: 'Mine' })).toBe('Mine');
    expect(descriptionFor({ slug: 'teal-vortex', description: null })).toBe(STARTER_COPY['teal-vortex']);
    expect(descriptionFor({ slug: 'brand-new', description: null })).toBe('');
  });
});

it('every starter text has a paragraph, colours and a style', () => {
  for (const [slug, text] of Object.entries(STARTER_COPY)) {
    const c = parseDescription(text);
    expect(c.paragraphs.length, slug).toBeGreaterThan(0);
    expect(c.colours, slug).toBeTruthy();
    expect(c.style, slug).toBeTruthy();
  }
});

it('summarise cuts at a word', () => {
  expect(summarise('short')).toBe('short');
  expect(summarise('alpha beta, gamma', 13)).toBe('alpha beta…');
});

it('formats sizes in cm and inches', () => {
  expect(formatSizeBoth(60, 90)).toBe('60 x 90 cm (23.5 x 35.5 in)');
  expect(formatSizeBoth(60, null)).toBe('');
  expect([orientation(60, 90), orientation(90, 60), orientation(60, 61)]).toEqual(['Portrait', 'Landscape', 'Square']);
});
