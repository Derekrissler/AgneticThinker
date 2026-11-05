/**
 * Answer normalization so "0.75", "3/4", "75%", "$0.75" and "x = 0.75 m" compare equal.
 *
 * Strategy:
 *  1. Lowercase, strip LaTeX wrappers, "answer:", "x =" prefixes, currency, thousands separators.
 *  2. Split multi-part answers ("x = 2 or x = -3", "2, -3") into parts; compare as sets.
 *  3. For each part, try to parse a number (int, decimal, fraction, mixed number, percent,
 *     scientific notation, sqrt-free). Trailing units are dropped.
 *  4. Numbers are equal within a small relative tolerance, or when the more precise one
 *     rounds to the less precise one (so 1/3 == 0.333, but 0.33 != 0.34).
 *  5. Non-numeric parts compare as canonical strings (whitespace/punctuation removed).
 */

export type Part = { kind: "num"; value: number; decimals: number } | { kind: "text"; value: string };

const UNIT_WORDS = new Set([
  "m", "cm", "mm", "km", "in", "inch", "inches", "ft", "feet", "yd", "mi", "miles",
  "g", "kg", "mg", "lb", "lbs", "oz", "s", "sec", "secs", "seconds", "min", "mins", "minutes",
  "h", "hr", "hrs", "hours", "days", "l", "ml", "n", "j", "w", "v", "a", "hz", "pa", "k",
  "deg", "degrees", "units", "dollars", "cents", "meters", "metres", "grams", "liters", "litres",
  "m/s", "km/h", "mph", "m^2", "m^3", "cm^2", "cm^3", "ft^2", "units^2", "sq", "square", "cubic",
  "°", "°c", "°f", "rad", "radians", "mol", "items", "people", "apples",
]);

function cleanup(raw: string): string {
  let s = raw.toLowerCase().trim();
  s = s.replace(/\\boxed\{([^}]*)\}/g, "$1");
  s = s.replace(/\\d?frac\{([^}]*)\}\{([^}]*)\}/g, "($1)/($2)");
  s = s.replace(/\\(left|right|,|;|!|\s)/g, "");
  s = s.replace(/[$€£¥]|\\\$/g, "");
  s = s.replace(/^\s*(final\s+)?answer\s*(is)?\s*[:=]?\s*/, "");
  s = s.replace(/^\s*(the\s+)?(option|choice)\s+/, "");
  s = s.replace(/[.\s]+$/, "");
  return s;
}

/** Split "x = 2 or x = -3", "2, -3", "2 and -3" into parts. Commas inside numbers like 1,000 are kept. */
export function splitParts(s: string): string[] {
  return s
    .replace(/(\d),(\d{3})(?!\d)/g, "$1$2") // thousands separators
    .split(/\s*(?:,|;|\bor\b|\band\b|\|)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
}

function stripVarPrefix(p: string): string {
  // "x = 2", "x1 = 2", "y ≈ 3.1", "f(2) = 5" -> right-hand side
  const m = p.match(/^[a-zͰ-Ͽ][a-z0-9_()Ͱ-Ͽ]*\s*(?:=|≈|~|is)\s*(.+)$/);
  return m ? m[1]!.trim() : p;
}

function stripUnits(p: string): string {
  const tokens = p.split(/\s+/);
  while (tokens.length > 1 && UNIT_WORDS.has(tokens[tokens.length - 1]!)) tokens.pop();
  let s = tokens.join(" ");
  // glued units: "5cm", "12kg", "3.5m/s", "90°"
  s = s.replace(/^([-+]?[\d.]+(?:\/[\d.]+)?)\s*([a-z°/^\d]*[a-z°][a-z°/^\d]*)$/, (all, num, unit) =>
    UNIT_WORDS.has(unit) ? num : all,
  );
  return s;
}

function decimalsOf(token: string): number {
  const m = token.match(/\.(\d+)/);
  return m ? m[1]!.length : 0;
}

/** Parse a single numeric token; returns undefined if not a plain number expression. */
export function parseNumber(p: string): { value: number; decimals: number } | undefined {
  let s = p.replace(/\s+/g, " ").trim();
  let scale = 1;
  if (s.endsWith("%")) {
    s = s.slice(0, -1).trim();
    scale = 0.01;
  }
  s = s.replace(/^\((.*)\)$/, "$1");
  const num = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?`;
  let m: RegExpMatchArray | null;
  if ((m = s.match(new RegExp(`^(${num})$`)))) {
    return { value: Number(m[1]) * scale, decimals: decimalsOf(m[1]!) + (scale === 1 ? 0 : 2) };
  }
  // fraction: 3/4, -3/4, (3)/(4)
  if ((m = s.match(new RegExp(`^\\(?(${num})\\)?\\s*/\\s*\\(?(${num})\\)?$`)))) {
    const d = Number(m[2]);
    if (d === 0) return undefined;
    return { value: (Number(m[1]) / d) * scale, decimals: Infinity };
  }
  // mixed number: 1 1/2, -2 3/4
  if ((m = s.match(/^([-+]?)(\d+)\s+(\d+)\s*\/\s*(\d+)$/))) {
    const d = Number(m[4]);
    if (d === 0) return undefined;
    const v = Number(m[2]) + Number(m[3]) / d;
    return { value: (m[1] === "-" ? -v : v) * scale, decimals: Infinity };
  }
  return undefined;
}

function canonicalText(p: string): string {
  return p.replace(/[\s*]/g, "").replace(/^\((.*)\)$/, "$1");
}

export function normalizeAnswer(raw: string): Part[] {
  const s = cleanup(raw);
  // Multiple choice: "b", "(b)", "b)", "b. 42" -> letter only
  const mc = s.match(/^\(?([a-e])\)?(?:[.)]|\s|$)/);
  if (mc && (s.length <= 3 || /^\(?[a-e][.)]\s/.test(s))) return [{ kind: "text", value: mc[1]! }];

  const parts = splitParts(s).map((p) => stripUnits(stripVarPrefix(p)));
  return parts
    .map((p): Part => {
      const n = parseNumber(p);
      return n ? { kind: "num", ...n } : { kind: "text", value: canonicalText(p) };
    })
    .sort(partOrder);
}

function partOrder(a: Part, b: Part): number {
  if (a.kind !== b.kind) return a.kind === "num" ? -1 : 1;
  if (a.kind === "num" && b.kind === "num") return a.value - b.value;
  return String(a.value).localeCompare(String(b.value));
}

function numbersEqual(
  a: { value: number; decimals: number },
  b: { value: number; decimals: number },
): boolean {
  const diff = Math.abs(a.value - b.value);
  const scale = Math.max(Math.abs(a.value), Math.abs(b.value), 1e-12);
  if (diff <= 1e-9 || diff / scale <= 1e-6) return true;
  // Allow rounding: compare at the coarser precision when at least one side is a rounded decimal.
  const places = Math.min(a.decimals, b.decimals);
  // Only for >= 2 decimal places, so 0.7 is not accepted for 3/4.
  if (Number.isFinite(places) && places >= 2) {
    return diff < 0.5 * 10 ** -places;
  }
  return false;
}

function partsEqual(a: Part, b: Part): boolean {
  if (a.kind === "num" && b.kind === "num") return numbersEqual(a, b);
  if (a.kind === "text" && b.kind === "text") return a.value === b.value;
  return false;
}

/** True when two final answers are equivalent after normalization. */
export function answersMatch(a: string, b: string): boolean {
  const pa = normalizeAnswer(a);
  const pb = normalizeAnswer(b);
  if (pa.length === 0 || pa.length !== pb.length) return false;
  return pa.every((p, i) => partsEqual(p, pb[i]!));
}
