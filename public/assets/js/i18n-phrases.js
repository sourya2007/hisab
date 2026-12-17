export const PATTERNS = [];

// Canonicalise RAW keys into PHRASES (exact match) and PATTERNS (regex for interpolated strings).
for (const [en, translations] of Object.entries(RAW)) {
  PHRASES[en] = translations;