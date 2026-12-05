/**
 * Name closeness (FR-13, FR-14, FR-16). Pure and repeatable: the same two names
 * always give the same answer (NFR-05).
 */

/** Edit distance that counts one swapped pair of neighbouring letters as one change. */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;
  let prev2: number[] = [];
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const cur = [i];
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
    }
    prev2 = prev;
    prev = cur;
  }
  return prev[lb];
}

function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.split(" ")) {
    if (!word) continue;
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  }
  return out;
}

/** Share of three-letter pieces the two texts have in common, 0 to 1 (the same kind of measure as Postgres pg_trgm). */
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/** Design values for "closely resembles" (open issue 14). Checked by the NFR-06 test. */
export const CLOSENESS = {
  /** Names of this many letters or more may differ by two changes; shorter names by one. */
  longNameLength: 6,
  maxEditsLong: 2,
  maxEditsShort: 1,
  /** Or: this share of three-letter pieces in common. */
  minTrigramSimilarity: 0.7,
} as const;

export type Closeness = { close: boolean; exact: boolean; score: number; edits: number };

/** Compares two names already put through normaliseName(). */
export function nameCloseness(a: string, b: string): Closeness {
  if (!a || !b) return { close: false, exact: false, score: 0, edits: Math.max(a.length, b.length) };
  if (a === b) return { close: true, exact: true, score: 1, edits: 0 };
  const edits = editDistance(a, b);
  const longer = Math.max(a.length, b.length);
  const allowed = longer >= CLOSENESS.longNameLength ? CLOSENESS.maxEditsLong : CLOSENESS.maxEditsShort;
  const trigram = trigramSimilarity(a, b);
  const editScore = 1 - edits / longer;
  const score = Math.max(trigram, editScore);
  const close = edits <= allowed || trigram >= CLOSENESS.minTrigramSimilarity;
  return { close, exact: false, score: Math.round(score * 1000) / 1000, edits };
}
