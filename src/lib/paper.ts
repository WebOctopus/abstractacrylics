/**
 * Paintings on paper are the ones in a category with "paper" in its name ("Acrylics on Paper").
 * They have no depth worth showing. Shared by the shop, the admin and the browser.
 */
export const isPaperCategory = (name: string) => /\bpaper\b/i.test(name);

/** Thickness used for the shadow of a sheet of paper in the room view, in cm. */
export const PAPER_DEPTH = 0.3;
