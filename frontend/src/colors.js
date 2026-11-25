// Stable colour-per-category assignment, shared by every chart/breakdown in the app so the
// same category string (e.g. "freight-logistics", "safety-critical") always gets the same
// colour no matter which tile or page is showing it -- a hash of the string picks a palette
// index rather than assigning colours in whatever order values happen to appear in, which
// would otherwise shuffle every time the underlying data (and therefore first-seen order)
// changed.
const PALETTE = [
  "#2563eb", "#0d9488", "#b45309", "#7c3aed", "#dc2626",
  "#059669", "#d97706", "#4338ca", "#be185d", "#0891b2",
  "#65a30d", "#9333ea", "#ea580c", "#0f766e", "#c026d3",
];

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export function colorFor(category) {
  const key = category == null || category === "" ? "(none)" : String(category);
  return PALETTE[hashString(key) % PALETTE.length];
}
