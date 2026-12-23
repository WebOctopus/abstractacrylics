/**
 * Imported paintings that have a straight-on photo cropped to the painting's edges, saved as
 * public/artworks/<slug>/flat.jpg. The room preview hangs this photo on the wall.
 */
export const FLAT_PHOTOS = new Set([
  'blue-and-gold-waves',
  'deep-blue-cells',
  'green-flow',
  'orange-and-blue-flow',
  'pink-and-navy-sweep',
  'red-and-blue-city',
  'teal-vortex',
]);

/**
 * Paintings whose only photo cuts off part of the picture. public/artworks/<slug>/room.jpg is the
 * whole sheet with the missing part filled in by stretching the photo's lowest strip. It is only
 * for the small room view, which says so, and never stands in for a photo of the painting.
 * Delete an entry once the painting has a full photo.
 */
export const FILLED_IN_PHOTOS = new Set(['orange-flowers-i', 'orange-flowers-ii']);
