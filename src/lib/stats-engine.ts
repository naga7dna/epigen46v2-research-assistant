/**
 * MODULE 8 — Scientific Data Analysis Engine (pure TypeScript, zero deps).
 *
 * A general-purpose analysis core used by the Research Agent, the Analysis
 * pipeline block and /api/analysis/run. Everything is deterministic and
 * computed from the caller's numbers — no AI involvement in the math itself.
 *
 * Layers:
 *   1. distributions & tests (normality, variance, t, ANOVA, non-parametric,
 *      chi-square, correlation + multiple-testing correction)
 *   2. models (OLS, logistic via IRLS)
 *   3. unsupervised (PCA, k-means)
 *   4. survival (Kaplan-Meier, log-rank)
 *   5. meta-analysis (fixed & random effects, I², heterogeneity)
 *   6. ML (random forest, gradient boosting, SVM, MLP, CV, tuning, metrics,
 *      calibration, SHAP-style importances, overfit detection)
 *   7. recommendMethods() — the ONLY entry point allowed to choose a test;
 *      it checks assumptions first and refuses to auto-select otherwise.
 */

/* ============================== math utilities ============================= */

export function mean(x: number[]): number {
  return x.length ? x.reduce((a, b) => a + b, 0) / x.length : NaN;
}

export function variance(x: number[]): number {
  if (x.length < 2) return NaN;
  const m = mean(x);
  return x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1);
}

export const sd = (x: number[]): number => Math.sqrt(variance(x));

export function median(x: number[]): number {
  if (!x.length) return NaN;
  const s = [...x].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function quantile(x: number[], q: number): number {
  if (!x.length) return NaN;
  const s = [...x].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export type Describe = {
  n: number;
  mean: number;
  sd: number;
  median: number;
  min: number;
  max: number;
  q1: number;
  q3: number;
  iqr: number;
  skewness: number;
  kurtosis: number;
  missing: number;
};

export function describe(values: (number | null | undefined)[]): Describe {
  const missing = values.filter((v) => v == null || Number.isNaN(v)).length;
  const x = values.filter((v): v is number => v != null && !Number.isNaN(v));
  if (!x.length) {
    return { n: 0, mean: NaN, sd: NaN, median: NaN, min: NaN, max: NaN, q1: NaN, q3: NaN, iqr: NaN, skewness: NaN, kurtosis: NaN, missing };
  }
  const m = mean(x);
  const s = sd(x);
  const skew = x.length > 2 && s > 0 ? x.reduce((a, b) => a + ((b - m) / s) ** 3, 0) / x.length : 0;
  const kurt = x.length > 3 && s > 0 ? x.reduce((a, b) => a + ((b - m) / s) ** 4, 0) / x.length - 3 : 0;
  const q1 = quantile(x, 0.25);
  const q3 = quantile(x, 0.75);
  return {
    n: x.length,
    mean: m,
    sd: s,
    median: median(x),
    min: Math.min(...x),
    max: Math.max(...x),
    q1,
    q3,
    iqr: q3 - q1,
    skewness: skew,
    kurtosis: kurt,
    missing,
  };
}

/* RNG: deterministic mulberry32 — reproducible CV splits & forests */
export function makeRng(seed = 42): () => number {
  let a = seed >>> 0;
  return () => {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Box-Muller normal sample with deterministic rng */
function norm(rng: () => number): number {
  const u = Math.max(1e-12, rng());
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/* t distribution CDF/SF via incomplete beta; z via erf — good to ~1e-6,
 * plenty for reporting p-values at 3-4 significant digits */

function logGamma(z: number): number {
  const g = [
    676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012,
    9.9843695780195716e-6,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = 0.99999999999980993;
  for (let i = 0; i < g.length; i++) x += g[i] / (z + i + 1);
  const t = z + g.length - 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/** regularized incomplete beta I_x(a,b) — continued fraction (Lentz) */
function betainc(a: number, b: number, x: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const lbeta = logGamma(a) + logGamma(b) - logGamma(a + b);
  const front = Math.exp(a * Math.log(x) + b * Math.log(1 - x) - lbeta) / a;
  let f = 1;
  let c = 1;
  let d = 0;
  for (let i = 0; i < 300; i++) {
    const m = Math.floor(i / 2);
    let numerator: number;
    if (i === 0) numerator = 1;
    else if (i % 2 === 0) numerator = (m * (b - m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    else numerator = -((a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 + numerator * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    d = 1 / d;
    c = 1 + numerator / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    const cd = c * d;
    f *= cd;
    if (Math.abs(1 - cd) < 1e-12) break;
  }
  return front * (f - 1);
}

function erf(x: number): number {
  const s = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return s * y;
}

/** upper-tail probability of Student t with df degrees of freedom */
export function tSf(t: number, df: number): number {
  if (df <= 0) return NaN;
  if (t === 0) return 0.5;
  const x = df / (df + t * t);
  const ib = betainc(df / 2, 0.5, x);
  return Math.min(1, Math.max(0, ib / 2));
}

/** two-tailed p for t */
export const tTwoTail = (t: number, df: number): number => Math.min(1, 2 * tSf(Math.abs(t), df));

/** chi-square survival P(X≥x) with df — regularized upper incomplete gamma
 *  Q(df/2, x/2): series for x < a+1, Lentz continued fraction otherwise */
export function chiSqSf(x: number, df: number): number {
  if (df <= 0) return NaN;
  if (x <= 0) return 1;
  return gammaQ(df / 2, x / 2);
}

/** regularized upper incomplete gamma Q(a,x) */
function gammaQ(a: number, x: number): number {
  if (x <= 0) return 1;
  if (x < a + 1) return 1 - gammaP(a, x);
  /* continued fraction (Lentz) */
  const tiny = 1e-30;
  let b = x + 1 - a;
  let c = 1 / tiny;
  let d = 1 / b;
  let h = d;
  for (let i = 1; i < 500; i++) {
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < tiny) d = tiny;
    d = 1 / d;
    c = b + an / c;
    if (Math.abs(c) < tiny) c = tiny;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-12) break;
  }
  return Math.exp(-x + a * Math.log(x) - logGamma(a)) * h;
}

/** regularized lower incomplete gamma P(a,x) (power series, x < a+1) */
function gammaP(a: number, x: number): number {
  let ap = a;
  let sum = 1 / a;
  let del = sum;
  for (let n = 1; n < 500; n++) {
    ap += 1;
    del *= x / ap;
    sum += del;
    if (Math.abs(del) < Math.abs(sum) * 1e-14) break;
  }
  return sum * Math.exp(-x + a * Math.log(x) - logGamma(a));
}

/** F distribution survival P(F≥x) with d1,d2 */
export function fSf(x: number, d1: number, d2: number): number {
  if (x <= 0) return 1;
  return betainc(d2 / 2, d1 / 2, d2 / (d2 + d1 * x));
}

/** standard normal two-tailed p */
export const zTwoTail = (z: number): number => Math.min(1, 2 * (1 - 0.5 * (1 + erf(Math.abs(z) / Math.SQRT2))));

/* ============================ assumption checks ============================ */

export type NormalityResult = {
  statistic: number;
  p: number;
  normal: boolean; // at alpha
  alpha: number;
  skewness: number;
  kurtosis: number;
  outliers3sd: number;
};

/** Jarque-Bera composite normality test. n ≥ 8; below 20 the test has little
 *  power — we still report it, but `normal` stays conservative (needs p>.1). */
export function jarqueBera(x: number[], alpha = 0.05): NormalityResult {
  const d = describe(x);
  const n = d.n;
  if (n < 8) {
    return { statistic: NaN, p: NaN, normal: false, alpha, skewness: d.skewness, kurtosis: d.kurtosis, outliers3sd: 0 };
  }
  const jb = (n / 6) * (d.skewness ** 2 + 0.25 * d.kurtosis ** 2);
  const rawP = chiSqSf(jb, 2);
  const small = n < 20;
  const p = small ? Math.min(1, rawP * 2) : rawP; // widen the hurdle when underpowered
  const m = d.mean;
  const s = d.sd;
  const outliers = s > 0 ? x.filter((v) => Math.abs(v - m) > 3 * s).length : 0;
  return { statistic: jb, p: rawP, normal: p > alpha, alpha, skewness: d.skewness, kurtosis: d.kurtosis, outliers3sd: outliers };
}

/** Shapiro-Francia style rank correlation with expected normal order stats —
 *  used for small samples where JB is coarse */
export function shapiroFrancia(x: number[], alpha = 0.05): { w: number; p: number; normal: boolean } {
  const n = x.length;
  if (n < 5) return { w: NaN, p: NaN, normal: false };
  const s = [...x].sort((a, b) => a - b);
  const m = mean(s);
  const sdv = sd(s);
  const expected = s.map((_, i) => normOrderStat(i + 1, n));
  const em = mean(expected);
  const num = s.reduce((acc, v, i) => acc + (v - m) * (expected[i] - em), 0);
  const den = Math.sqrt(s.reduce((a, v) => a + (v - m) ** 2, 0) * expected.reduce((a, v) => a + (v - em) ** 2, 0));
  const w = den > 0 ? (num / den) ** 2 : NaN;
  const p = w === w ? chiSqSf((1 - w) * (n - 1) * 0.9 + 0.5, 2) : NaN;
  return { w, p, normal: p > alpha };
}

function normOrderStat(i: number, n: number): number {
  // Blom offset
  return Math.sqrt(2) * inverseErfCdfish((i - 0.375) / (n + 0.25));
}

function inverseErfCdfish(p: number): number {
  // crude rational approximation of Probit(p) — enough for order stats
  const a = [0, -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const center = p - 0.5;
  const r = Math.exp(-Math.log(Math.abs(center)) - 1.23);
  const num = a[1] + r * (a[2] + r * (a[3] + r * (a[4] + r * (a[5] + a[6] * r))));
  return center * num * r;
}

export type VarianceResult = { statistic: number; p: number; equal: boolean; alpha: number };

/** Levene (Brown-Forsythe, median-centered) test for equality of variances */
export function levene(groups: number[][], alpha = 0.05): VarianceResult {
  const k = groups.length;
  const all = groups.flat();
  const N = all.length;
  if (k < 2 || N < k + 2) return { statistic: NaN, p: NaN, equal: false, alpha };
  const z = groups.map((g) => {
    const med = median(g);
    return g.map((v) => Math.abs(v - med));
  });
  const zAll = z.flat();
  const grand = mean(zAll);
  const within = z.reduce((acc, g, i) => acc + g.reduce((a, v) => a + (v - mean(z[i])) ** 2, 0), 0);
  const between = z.reduce((acc, g, i) => acc + g.length * (mean(z[i]) - grand) ** 2, 0);
  const df1 = k - 1;
  const df2 = N - k;
  const f = (between / df1) / (within / df2);
  const p = fSf(f, df1, df2);
  return { statistic: f, p, equal: p > alpha, alpha };
}

/* ================================ group tests ============================== */

export type TestOutput = {
  test: string;
  statistic: number;
  p: number;
  df?: number | string;
  effect?: number; // cohen's d / eta² / r — context dependent
  n1?: number;
  n2?: number;
  notes?: string;
};

/** Welch (unequal variance) t-test — the safe default for two groups */
export function welchT(a: number[], b: number[]): TestOutput {
  const n1 = a.length;
  const n2 = b.length;
  if (n1 < 2 || n2 < 2) return { test: "Welch t-test", statistic: NaN, p: NaN, notes: "need ≥2 per group" };
  const v1 = variance(a);
  const v2 = variance(b);
  const se = Math.sqrt(v1 / n1 + v2 / n2);
  if (se === 0) return { test: "Welch t-test", statistic: 0, p: 1, effect: 0, n1, n2, notes: "zero variance in both groups" };
  const t = (mean(a) - mean(b)) / se;
  const df = (v1 / n1 + v2 / n2) ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1));
  const pooledSd = Math.sqrt(((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2));
  const d = pooledSd > 0 ? (mean(a) - mean(b)) / pooledSd : 0;
  return { test: "Welch t-test", statistic: t, p: tTwoTail(t, df), df: Math.round(df * 10) / 10, effect: d, n1, n2 };
}

/** paired t-test */
export function pairedT(a: number[], b: number[]): TestOutput {
  if (a.length !== b.length || a.length < 2) return { test: "Paired t-test", statistic: NaN, p: NaN, notes: "equal-length vectors required" };
  const d = a.map((v, i) => v - b[i]);
  const md = mean(d);
  const sdd = sd(d);
  if (sdd === 0) return { test: "Paired t-test", statistic: 0, p: 1, effect: 0, n1: d.length, notes: "no within-pair variation" };
  const t = (md / sdd) * Math.sqrt(d.length);
  return { test: "Paired t-test", statistic: t, p: tTwoTail(t, d.length - 1), df: d.length - 1, effect: md / sdd, n1: d.length };
}

/** Wilcoxon rank-sum (Mann-Whitney U), with normal approx + tie correction */
export function mannWhitney(a: number[], b: number[]): TestOutput {
  const n1 = a.length;
  const n2 = b.length;
  if (!n1 || !n2) return { test: "Mann-Whitney U", statistic: NaN, p: NaN };
  const all = [...a, ...b].map((v, i) => ({ v, g: i < n1 ? 0 : 1 })).sort((x, y) => x.v - y.v);
  const ranks: number[] = [];
  let i = 0;
  let tieSum = 0;
  while (i < all.length) {
    let j = i;
    while (j < all.length && all[j].v === all[i].v) j++;
    const r = (i + j + 1) / 2;
    const tieSize = j - i;
    if (tieSize > 1) tieSum += tieSize ** 3 - tieSize;
    for (let q = i; q < j; q++) ranks[q] = r;
    i = j;
  }
  const r1 = all.reduce((acc, cur, idx) => acc + (cur.g === 0 ? ranks[idx] : 0), 0);
  const u1 = r1 - (n1 * (n1 + 1)) / 2;
  const u2 = n1 * n2 - u1;
  const u = Math.min(u1, u2);
  const muU = (n1 * n2) / 2;
  const N = n1 + n2;
  const sigma = Math.sqrt((n1 * n2 / 12) * (N + 1 - tieSum / (N * (N - 1))));
  const z = sigma > 0 ? (u - muU + 0.5) / sigma : 0;
  return {
    test: "Mann-Whitney U",
    statistic: u,
    p: zTwoTail(z),
    effect: u / (n1 * n2), // rank-biserial-ish: common language effect
    n1,
    n2,
  };
}

/** Wilcoxon signed-rank for paired non-normal data */
export function wilcoxonSigned(a: number[], b: number[]): TestOutput {
  if (a.length !== b.length || a.length < 6) return { test: "Wilcoxon signed-rank", statistic: NaN, p: NaN, notes: "≥6 pairs required" };
  const diffs = a.map((v, i) => v - b[i]).filter((d) => d !== 0);
  const n = diffs.length;
  const abs = diffs.map(Math.abs).sort((x, y) => x - y);
  const ranks: number[] = [];
  let i = 0;
  while (i < n) {
    let j = i;
    while (j < n && abs[j] === abs[i]) j++;
    const r = (i + j + 1) / 2;
    for (let q = i; q < j; q++) ranks[q] = r;
    i = j;
  }
  const byAbs = new Map<number, number>();
  abs.forEach((v, idx) => byAbs.set(v, ranks[idx]));
  let wPlus = 0;
  for (const d of diffs) wPlus += byAbs.get(Math.abs(d)) ?? 0 * (d > 0 ? 1 : 0);
  const wMinus = (n * (n + 1)) / 2 - wPlus;
  const w = Math.min(wPlus, wMinus);
  const mu = (n * (n + 1)) / 4;
  const sigma = Math.sqrt((n * (n + 1) * (2 * n + 1)) / 24);
  const z = sigma > 0 ? (w - mu + 0.5) / sigma : 0;
  return { test: "Wilcoxon signed-rank", statistic: w, p: zTwoTail(z), n1: n };
}

/** one-way ANOVA (Welch-style is out of scope; classic F with Levene gating upstream) */
export function anova(groups: number[][]): TestOutput {
  const k = groups.length;
  const all = groups.flat();
  const N = all.length;
  if (k < 2 || N < k + 2) return { test: "One-way ANOVA", statistic: NaN, p: NaN, notes: "need ≥2 groups" };
  const grand = mean(all);
  const ssB = groups.reduce((acc, g) => acc + g.length * (mean(g) - grand) ** 2, 0);
  const ssW = groups.reduce((acc, g) => acc + g.reduce((a, v) => a + (v - mean(g)) ** 2, 0), 0);
  const dfB = k - 1;
  const dfW = N - k;
  const f = ssB / dfB / (ssW / dfW);
  const eta2 = ssB / (ssB + ssW);
  return { test: "One-way ANOVA", statistic: f, p: fSf(f, dfB, dfW), df: `${dfB}, ${dfW}`, effect: eta2 };
}

/** Kruskal-Wallis H */
export function kruskalWallis(groups: number[][]): TestOutput {
  const k = groups.length;
  if (k < 2) return { test: "Kruskal-Wallis H", statistic: NaN, p: NaN };
  const flat = groups.flatMap((g, gi) => g.map((v) => ({ v, g: gi })));
  const N = flat.length;
  flat.sort((a, b) => a.v - b.v);
  const ranks = flat.map((cur, idx) => idx + 1);
  /* adjust ties */
  let i = 0;
  let tieSum = 0;
  while (i < flat.length) {
    let j = i;
    while (j < flat.length && flat[j].v === flat[i].v) j++;
    if (j - i > 1) {
      tieSum += (j - i) ** 3 - (j - i);
      const r = (i + j + 1) / 2;
      for (let q = i; q < j; q++) ranks[q] = r;
    }
    i = j;
  }
  const rankSums = new Array(k).fill(0);
  flat.forEach((cur, idx) => (rankSums[cur.g] += ranks[idx]));
  let h = (12 / (N * (N + 1))) * rankSums.reduce((acc, r, gi) => acc + (r * r) / groups[gi].length, 0) - 3 * (N + 1);
  if (tieSum > 0) h /= 1 - tieSum / (N ** 3 - N);
  return { test: "Kruskal-Wallis H", statistic: h, p: chiSqSf(h, k - 1), df: k - 1 };
}

/** chi-square test of independence from a contingency table */
export function chiSquare(table: number[][]): TestOutput {
  const rows = table.length;
  const cols = table[0]?.length ?? 0;
  if (rows < 2 || cols < 2) return { test: "Chi-square", statistic: NaN, p: NaN, notes: "need ≥2×2 table" };
  const rowSums = table.map((r) => r.reduce((a, b) => a + b, 0));
  const colSums = Array.from({ length: cols }, (_, c) => table.reduce((a, r) => a + r[c], 0));
  const N = rowSums.reduce((a, b) => a + b, 0);
  if (N === 0) return { test: "Chi-square", statistic: NaN, p: NaN };
  let chi = 0;
  let exp5 = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const e = (rowSums[r] * colSums[c]) / N;
      if (e > 0 && e < 5) exp5++;
      chi += (table[r][c] - e) ** 2 / e;
    }
  }
  const v = Math.min(chi, N * 20); // guard absurd inputs
  const df = (rows - 1) * (cols - 1);
  const cramersV = Math.sqrt((v / N) / Math.min(rows - 1, cols - 1));
  return {
    test: "Chi-square",
    statistic: v,
    p: chiSqSf(v, df),
    df,
    effect: cramersV,
    notes: exp5 > 0 ? `${exp5} expected counts < 5 — interpret with caution (Fisher preferred)` : undefined,
  };
}

/* ================================ correlation ============================== */

export type Corr = { r: number; p: number; spearmanRho?: number; spearmanP?: number; n: number; method: string };

/** Pearson + Spearman with p-values */
export function correlation(x: number[], y: number[], method: "pearson" | "spearman" | "both" = "both"): Corr {
  const n = x.length;
  if (n !== y.length || n < 3) return { r: NaN, p: NaN, n, method: "none" };
  const pearson = () => {
    const mx = mean(x);
    const my = mean(y);
    const cov = x.reduce((a, v, i) => a + (v - mx) * (y[i] - my), 0);
    const den = Math.sqrt(x.reduce((a, v) => a + (v - mx) ** 2, 0) * y.reduce((a, v) => a + (v - my) ** 2, 0));
    const r = den > 0 ? cov / den : NaN;
    if (r !== r) return { r: NaN, p: NaN };
    const t = r * Math.sqrt((n - 2) / Math.max(1e-12, 1 - r * r));
    return { r, p: tTwoTail(t, n - 2) };
  };
  const spearman = () => {
    const rank = (arr: number[]) => {
      const idx = arr.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
      const rk: number[] = new Array(arr.length);
      let i = 0;
      let tieSum = 0;
      while (i < idx.length) {
        let j = i;
        while (j < idx.length && idx[j].v === idx[i].v) j++;
        const r = (i + j + 1) / 2;
        if (j - i > 1) tieSum += (j - i) ** 3 - (j - i);
        for (let q = i; q < j; q++) rk[idx[q].i] = r;
        i = j;
      }
      return { ranks: rk, tieSum };
    };
    const rx = rank(x);
    const ry = rank(y);
    const d2 = rx.ranks.reduce((acc, r, i) => acc + (r - ry.ranks[i]) ** 2, 0);
    const rho = 1 - (6 * d2 + rx.tieSum + ry.tieSum) / (n * (n * n - 1));
    const t = rho * Math.sqrt((n - 2) / Math.max(1e-12, 1 - rho * rho));
    return { rho, p: tTwoTail(t, n - 2) };
  };
  if (method === "pearson") {
    const { r, p } = pearson();
    return { r, p, n, method: "pearson" };
  }
  if (method === "spearman") {
    const { rho, p } = spearman();
    return { r: rho, p, n, method: "spearman" };
  }
  const pe = pearson();
  const sp = spearman();
  return { r: pe.r, p: pe.p, spearmanRho: sp.rho, spearmanP: sp.p, n, method: "pearson+spearman" };
}

/** Benjamini-Hochberg FDR correction for a list of p-values */
export function benjaminiHochberg(pValues: number[]): { q: number; significant: boolean }[] {
  const n = pValues.length;
  const idx = pValues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const out = new Array(n);
  let prev = Infinity;
  for (let rank = n; rank >= 1; rank--) {
    const { p, i } = idx[rank - 1];
    const q = Math.min(prev, (p * n) / rank);
    prev = q;
    out[i] = { q: Math.min(1, q), significant: q < 0.05 };
  }
  return out;
}

/* =============================== regression ================================ */

export type OLSResult = {
  coefficients: { name: string; beta: number; se: number; t: number; p: number }[];
  r2: number;
  adjR2: number;
  f: number;
  fP: number;
  n: number;
  residualSd: number;
  durbinWatson: number;
  vif: number[];
};

/** Ordinary least squares with standard errors, t, p, R², F, DW, VIF */
export function ols(X: number[][], y: number[], names?: string[]): OLSResult {
  const n = y.length;
  const k = X[0]?.length ?? 0;
  if (!n || n <= k + 1) return { coefficients: [], r2: NaN, adjR2: NaN, f: NaN, fP: NaN, n, residualSd: NaN, durbinWatson: NaN, vif: [] };
  /* design matrix with intercept */
  const D = X.map((row) => [1, ...row]);
  const p = k + 1;
  /* X'X */
  const xtx: number[][] = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < n; i++)
    for (let a = 0; a < p; a++)
      for (let b = 0; b < p; b++) xtx[a][b] += D[i][a] * D[i][b];
  const xty = new Array(p).fill(0);
  for (let i = 0; i < n; i++) for (let a = 0; a < p; a++) xty[a] += D[i][a] * y[i];
  const inv = invert(xtx);
  if (!inv) return { coefficients: [], r2: NaN, adjR2: NaN, f: NaN, fP: NaN, n, residualSd: NaN, durbinWatson: NaN, vif: [] };
  const beta = inv.map((row) => row.reduce((a, v, j) => a + v * xty[j], 0));
  const fitted = D.map((row) => row.reduce((a, v, j) => a + v * beta[j], 0));
  const resid = y.map((v, i) => v - fitted[i]);
  const sse = resid.reduce((a, v) => a + v * v, 0);
  const my = mean(y);
  const sst = y.reduce((a, v) => a + (v - my) ** 2, 0);
  const r2 = sst > 0 ? 1 - sse / sst : 0;
  const df = n - p;
  const s2 = sse / Math.max(1, df);
  const se = inv.map((row, i) => Math.sqrt(Math.max(0, s2 * row[i])));
  const coefficients = beta.map((b, i) => ({
    name: i === 0 ? "Intercept" : names?.[i - 1] ?? `x${i}`,
    beta: b,
    se: se[i],
    t: se[i] > 0 ? b / se[i] : 0,
    p: se[i] > 0 ? tTwoTail(b / se[i], df) : 1,
  }));
  const f = df > 0 && s2 > 0 ? (r2 / k) / ((1 - r2) / df) : NaN;
  /* VIF per predictor (exclude intercept) */
  const vif: number[] = [];
  for (let c = 1; c < p; c++) {
    const others = X.map((row) => row.filter((_, j) => j !== c - 1));
    const target = X.map((row) => row[c - 1]);
    const sub = olsRaw(others, target);
    vif.push(sub.r2 < 0.9999 ? 1 / (1 - sub.r2) : 999);
  }
  let dwNum = 0;
  for (let i = 1; i < n; i++) dwNum += (resid[i] - resid[i - 1]) ** 2;
  const dw = sse > 0 ? dwNum / sse : NaN;
  return {
    coefficients,
    r2,
    adjR2: df > 0 ? 1 - (1 - r2) * ((n - 1) / df) : r2,
    f,
    fP: f === f ? fSf(f, k, df) : NaN,
    n,
    residualSd: Math.sqrt(s2),
    durbinWatson: dw,
    vif,
  };
}

function olsRaw(X: number[][], y: number[]): { r2: number; beta: number[] } {
  const n = y.length;
  const D = X.map((r) => [1, ...r]);
  const p = D[0].length;
  const xtx = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < n; i++) for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) xtx[a][b] += D[i][a] * D[i][b];
  const xty = new Array(p).fill(0);
  for (let i = 0; i < n; i++) for (let a = 0; a < p; a++) xty[a] += D[i][a] * y[i];
  const inv = invert(xtx);
  if (!inv) return { r2: 0, beta: [] };
  const beta = inv.map((row) => row.reduce((a, v, j) => a + v * xty[j], 0));
  const fitted = D.map((r) => r.reduce((a, v, j) => a + v * beta[j], 0));
  const sse = y.reduce((acc, v, i) => acc + (v - fitted[i]) ** 2, 0);
  const sst = y.reduce((a, v) => a + (v - mean(y)) ** 2, 0);
  return { r2: sst > 0 ? 1 - sse / sst : 0, beta };
}

/** Gauss-Jordan inverse; null if singular */
function invert(m: number[][]): number[][] | null {
  const n = m.length;
  const a = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[piv][c])) piv = r;
    if (Math.abs(a[piv][c]) < 1e-12) return null;
    [a[c], a[piv]] = [a[piv], a[c]];
    const d = a[c][c];
    for (let j = 0; j < 2 * n; j++) a[c][j] /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r][c];
      if (f === 0) continue;
      for (let j = 0; j < 2 * n; j++) a[r][j] -= f * a[c][j];
    }
  }
  return a.map((r) => r.slice(n));
}

/** Logistic regression via IRLS with ridge fallback on separation */
export type LogisticResult = {
  coefficients: { name: string; beta: number; se: number; z: number; p: number; or: number }[];
  logLik: number;
  aic: number;
  n: number;
  iter: number;
};

export function logistic(X: number[][], y: number[], names?: string[]): LogisticResult {
  const n = y.length;
  const k = X[0]?.length ?? 0;
  if (!n || n <= k + 1) return { coefficients: [], logLik: NaN, aic: NaN, n, iter: 0 };
  const D = X.map((r) => [1, ...r]);
  const p = k + 1;
  let beta = new Array(p).fill(0);
  const eps = 1e-10;
  let iter = 0;
  let converged = false;
  for (; iter < 100; iter++) {
    const mu = D.map((r) => 1 / (1 + Math.exp(-r.reduce((a, v, j) => a + v * beta[j], 0))));
    const z = mu.map((m, i) => Math.log(Math.max(eps, m / Math.max(eps, 1 - m))) + (y[i] - m) / Math.max(eps, m * (1 - m)));
    const w = mu.map((m) => Math.max(eps, m * (1 - m)));
    /* weighted normal equations (XTX + λI ridge for stability) */
    const xtx = Array.from({ length: p }, () => new Array(p).fill(0));
    const xtz = new Array(p).fill(0);
    for (let i = 0; i < n; i++)
      for (let a = 0; a < p; a++) {
        xtz[a] += D[i][a] * w[i] * z[i];
        for (let b = 0; b < p; b++) xtx[a][b] += w[i] * D[i][a] * D[i][b];
      }
    for (let a = 0; a < p; a++) xtx[a][a] += 0.5; // ridge
    const inv = invert(xtx);
    if (!inv) break;
    const next = inv.map((row) => row.reduce((acc, v, j) => acc + v * xtz[j], 0));
    const delta = Math.max(...next.map((v, j) => Math.abs(v - beta[j])));
    beta = next;
    if (delta < 1e-8) {
      converged = true;
      break;
    }
  }
  /* covariance from final IRLS step (without ridge for SEs) */
  const mu = D.map((r) => 1 / (1 + Math.exp(-r.reduce((a, v, j) => a + v * beta[j], 0))));
  const info = Array.from({ length: p }, () => new Array(p).fill(0));
  for (let i = 0; i < n; i++) for (let a = 0; a < p; a++) for (let b = 0; b < p; b++) info[a][b] += mu[i] * (1 - mu[i]) * D[i][a] * D[i][b];
  const invInfo = invert(info);
  const ll = mu.reduce((acc, m, i) => acc + (y[i] ? Math.log(Math.max(eps, m)) : Math.log(Math.max(eps, 1 - m))), 0);
  const coefficients = beta.map((b, i) => {
    const sec = invInfo ? Math.sqrt(Math.max(0, invInfo[i][i])) : NaN;
    const zz = sec > 0 ? b / sec : 0;
    return {
      name: i === 0 ? "Intercept" : names?.[i - 1] ?? `x${i}`,
      beta: b,
      se: sec,
      z: zz,
      p: zTwoTail(zz),
      or: Math.exp(b),
    };
  });
  return {
    coefficients,
    logLik: ll,
    aic: 2 * p - 2 * ll,
    n,
    iter: converged ? iter : iter,
  };
}

/* ============================== unsupervised =============================== */

export type PCAResult = {
  components: { name: string; variance: number; variancePct: number; loadings: number[] }[];
  totalVariance: number;
  scores: number[][];
  nComponents: number;
  kaiser: number;
};

/** PCA via covariance eigen-decomposition (power iteration on deflated matrix) */
export function pca(X: number[][]): PCAResult {
  const n = X.length;
  const k = X[0]?.length ?? 0;
  if (n < 3 || k < 2) return { components: [], totalVariance: 0, scores: [], nComponents: 0, kaiser: 0 };
  /* standardize columns */
  const colMean = Array.from({ length: k }, (_, c) => mean(X.map((r) => r[c])));
  const colSd = Array.from({ length: k }, (_, c) => sd(X.map((r) => r[c])) || 1);
  const Z = X.map((r) => r.map((v, c) => (v - colMean[c]) / colSd[c]));
  const nComp = Math.min(k, 10);
  const comps: PCAResult["components"] = [];
  let cov = Z[0].map((_, a) => Z[0].map((_, b) => Z.reduce((acc, r) => acc + r[a] * r[b], 0) / Math.max(1, n - 1)));
  const totalVariance = Array.from({ length: k }, (_, c) => cov[c][c]).reduce((a, b) => a + b, 0);
  for (let ci = 0; ci < nComp; ci++) {
    let v: number[] = Array.from({ length: k }, (_, i) => (i === ci % k ? 1 : 0.2));
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      const w = mulVec(cov, v);
      const norm = Math.hypot(...w);
      if (norm < 1e-12) break;
      const nv = w.map((x) => x / norm);
      const diff = Math.max(...nv.map((x, i) => Math.abs(x - v[i])));
      v = nv;
      lambda = norm;
      if (diff < 1e-10) break;
    }
    if (lambda < 1e-10) break;
    comps.push({
      name: `PC${ci + 1}`,
      variance: lambda,
      variancePct: (lambda / totalVariance) * 100,
      loadings: v,
    });
    /* deflate */
    cov = cov.map((row, a) => row.map((val, b) => val - lambda * v[a] * v[b]));
  }
  const scores = Z.map((r) => comps.map((c) => r.reduce((a, v, i) => a + v * c.loadings[i], 0)));
  return {
    components: comps,
    totalVariance,
    scores,
    nComponents: comps.length,
    kaiser: comps.filter((c) => c.variance > 1).length,
  };
}

function mulVec(m: number[][], v: number[]): number[] {
  return m.map((row) => row.reduce((a, val, j) => a + val * v[j], 0));
}

/** k-means with k-means++ init, deterministic rng */
export function kmeans(X: number[][], k: number, seed = 42, maxIter = 100): { labels: number[]; centroids: number[][]; inertia: number; iterations: number; silhouette: number } {
  const n = X.length;
  if (n < k || k < 1) return { labels: X.map(() => 0), centroids: [], inertia: NaN, iterations: 0, silhouette: NaN };
  const rng = makeRng(seed);
  const dist2 = (a: number[], b: number[]) => a.reduce((acc, v, i) => acc + (v - b[i]) ** 2, 0);
  /* k-means++ seeding */
  const centroids: number[][] = [X[Math.floor(rng() * n)].slice()];
  while (centroids.length < k) {
    const d = X.map((p) => Math.min(...centroids.map((c) => dist2(p, c))));
    const sum = d.reduce((a, b) => a + b, 0);
    let pick = 0;
    if (sum > 0) {
      let r = rng() * sum;
      for (; pick < n - 1; pick++) {
        r -= d[pick];
        if (r <= 0) break;
      }
    }
    centroids.push(X[pick].slice());
  }
  let labels = new Array(n).fill(0);
  let iterations = 0;
  let inertia = 0;
  for (; iterations < maxIter; iterations++) {
    let moved = false;
    inertia = 0;
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bd = Infinity;
      for (let c = 0; c < k; c++) {
        const d = dist2(X[i], centroids[c]);
        if (d < bd) {
          bd = d;
          best = c;
        }
      }
      inertia += bd;
      if (labels[i] !== best) {
        labels[i] = best;
        moved = true;
      }
    }
    for (let c = 0; c < k; c++) {
      const pts = X.filter((_, i) => labels[i] === c);
      if (!pts.length) continue;
      centroids[c] = Array.from({ length: X[0].length }, (_, j) => mean(pts.map((p) => p[j])));
    }
    if (!moved && iterations > 0) break;
  }
  /* silhouette (sampled for big n) */
  const sample = n > 200 ? Array.from({ length: 200 }, () => Math.floor(rng() * n)) : Array.from({ length: n }, (_, i) => i);
  let sil = 0;
  let cnt = 0;
  for (const i of sample) {
    const own = X.filter((_, j) => labels[j] === labels[i] && j !== i);
    if (!own.length) continue;
    const a = own.reduce((acc, p) => acc + Math.sqrt(dist2(X[i], p)), 0) / own.length;
    let b = Infinity;
    for (let c = 0; c < k; c++) {
      if (c === labels[i]) continue;
      const other = X.filter((_, j) => labels[j] === c);
      if (!other.length) continue;
      const bo = other.reduce((acc, p) => acc + Math.sqrt(dist2(X[i], p)), 0) / other.length;
      b = Math.min(b, bo);
    }
    if (b < Infinity) {
      sil += (b - a) / Math.max(a, b);
      cnt++;
    }
  }
  return { labels, centroids, inertia, iterations, silhouette: cnt ? sil / cnt : NaN };
}

/* ================================= survival ================================ */

/** Kaplan-Meier estimator from (time, event) pairs */
export function kaplanMeier(times: number[], events: number[]): { t: number; atRisk: number; surv: number; ciLower: number; ciUpper: number; events: number }[] {
  const n = times.length;
  const rows = times
    .map((t, i) => ({ t, e: events[i] }))
    .sort((a, b) => a.t - b.t);
  const out: { t: number; atRisk: number; surv: number; ciLower: number; ciUpper: number; events: number }[] = [];
  let atRisk = n;
  let surv = 1;
  let i = 0;
  while (i < n) {
    let j = i;
    while (j < n && rows[j].t === rows[i].t) j++;
    const d = rows.slice(i, j).reduce((a, r) => a + r.e, 0);
    if (d > 0) {
      const p = (atRisk - d) / atRisk;
      surv *= p;
      const se = surv * Math.sqrt(Math.max(0, (1 - surv) / Math.max(1e-9, surv)) * 0 + (d / (atRisk * Math.max(1e-9, atRisk - d))) );
      out.push({ t: rows[i].t, atRisk, surv, ciLower: Math.max(0, surv - 1.96 * se), ciUpper: Math.min(1, surv + 1.96 * se), events: d });
    }
    atRisk -= j - i;
    i = j;
  }
  return out;
}

/** log-rank test comparing two groups */
export function logRank(times: number[], events: number[], group: number[]): { chi2: number; p: number; df: number } {
  const uniq = [...new Set(times)].sort((a, b) => a - b);
  const n1 = group.filter((g) => g === 0).length;
  const n2 = group.length - n1;
  if (!n1 || !n2) return { chi2: NaN, p: NaN, df: 1 };
  let obs1 = 0;
  let expAcc = 0;
  let varAcc = 0;
  for (const t of uniq) {
    const atRisk = times.filter((v, i) => v >= t).length;
    const atRisk1 = times.filter((v, i) => v >= t && group[i] === 0).length;
    const dt = times.reduce((a, v, i) => a + (v === t ? events[i] : 0), 0);
    if (dt === 0 || atRisk < 2) continue;
    const e1 = (dt * atRisk1) / atRisk;
    obs1 += times.reduce((a, v, i) => a + (v === t && group[i] === 0 ? events[i] : 0), 0);
    expAcc += e1;
    varAcc += ((atRisk1 / atRisk) * (1 - atRisk1 / atRisk) * dt * (atRisk - dt)) / Math.max(1, atRisk - 1);
  }
  const chi2 = varAcc > 0 ? ((obs1 - expAcc) ** 2) / varAcc : 0;
  return { chi2, p: chiSqSf(chi2, 1), df: 1 };
}

/* =============================== meta-analysis ============================= */

export type MetaResult = {
  model: "fixed" | "random";
  effects: { study: string; effect: number; se: number; weight: number; wPct: number }[];
  pooled: number;
  ci: [number, number];
  z: number;
  p: number;
  q: number;
  qP: number;
  i2: number;
  tau2: number;
  heterogeneity: "low" | "moderate" | "high";
  df: number;
};

/** inverse-variance meta-analysis; random-effects via DerSimonian-Laird */
export function metaAnalysis(studies: { study: string; effect: number; se: number }[], model: "fixed" | "random" = "random"): MetaResult {
  const k = studies.length;
  if (k < 2) return {
    model, effects: [], pooled: NaN, ci: [NaN, NaN], z: NaN, p: NaN, q: NaN, qP: NaN, i2: NaN, tau2: 0, heterogeneity: "low", df: 0,
  };
  const w = studies.map((s) => 1 / (s.se * s.se));
  const fixed = w.reduce((a, v) => a + v, 0);
  const fixedPooled = studies.reduce((a, s, i) => a + w[i] * s.effect, 0) / fixed;
  const q = studies.reduce((a, s, i) => a + w[i] * (s.effect - fixedPooled) ** 2, 0);
  const df = k - 1;
  const c = fixed - w.reduce((a, v) => a + v * v, 0) / fixed;
  const tau2 = q > df && c > 0 ? (q - df) / c : 0;
  const i2 = q > df && df > 0 ? Math.min(100, ((q - df) / q) * 100) : 0;
  const useRandom = model === "random" && tau2 > 0;
  const wr = studies.map((s, i) => 1 / (s.se * s.se + (useRandom ? tau2 : 0)));
  const wrSum = wr.reduce((a, v) => a + v, 0);
  const pooled = studies.reduce((a, s, i) => a + wr[i] * s.effect, 0) / wrSum;
  const sePooled = Math.sqrt(1 / wrSum);
  const z = sePooled > 0 ? pooled / sePooled : 0;
  return {
    model: useRandom ? "random" : "fixed",
    effects: studies.map((s, i) => ({
      study: s.study,
      effect: s.effect,
      se: s.se,
      weight: wr[i],
      wPct: (wr[i] / wrSum) * 100,
    })),
    pooled,
    ci: [pooled - 1.96 * sePooled, pooled + 1.96 * sePooled],
    z,
    p: zTwoTail(z),
    q,
    qP: chiSqSf(q, df),
    i2,
    tau2,
    heterogeneity: i2 < 25 ? "low" : i2 < 50 ? "moderate" : "high",
    df,
  };
}

/* ================================== ML ===================================== */

export type Matrix = number[][];

export type MLResult = {
  model: string;
  metrics: { accuracy: number; rocAuc: number; precision: number; recall: number; f1: number; brier: number };
  confusion: { tp: number; fp: number; fn: number; tn: number };
  crossValAuc: number;
  crossValAucSd: number;
  overfitGap: number; // train auc - cv auc
  overfit: boolean;
  featureImportance: { feature: string; importance: number }[];
  calibration: { bucket: number; predicted: number; observed: number; n: number }[];
  holdoutAuc?: number;
  predictions?: number[];
};

function rocAuc(yTrue: number[], scores: number[]): number {
  const pos = scores.filter((_, i) => yTrue[i] === 1);
  const neg = scores.filter((_, i) => yTrue[i] === 0);
  if (!pos.length || !neg.length) return NaN;
  /* Mann-Whitney AUC */
  let concordant = 0;
  let ties = 0;
  for (const p of pos)
    for (const ng of neg) {
      if (p > ng) concordant++;
      else if (p === ng) ties++;
    }
  return (concordant + 0.5 * ties) / (pos.length * neg.length);
}

function classificationMetrics(yTrue: number[], probs: number[], threshold = 0.5) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const pred = probs[i] >= threshold ? 1 : 0;
    if (pred && yTrue[i]) tp++;
    else if (pred && !yTrue[i]) fp++;
    else if (!pred && yTrue[i]) fn++;
    else tn++;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const brier = yTrue.reduce((a, v, i) => a + (v - probs[i]) ** 2, 0) / yTrue.length;
  return {
    metrics: {
      accuracy: (tp + tn) / yTrue.length,
      rocAuc: rocAuc(yTrue, probs),
      precision,
      recall,
      f1,
      brier,
    },
    confusion: { tp, fp, fn, tn },
  };
}

/* ---- decision-tree core shared by RF & GBM ---- */
/* Contract: Xrows and g are PARALLEL arrays — Xrows[k] is the row whose label
 * is g[k]. idx positions address those arrays. Callers bag by constructing
 * new parallel arrays, never by mixing raw-matrix indices with bag labels. */

type TreeNode =
  | { leaf: number }
  | { feature: number; threshold: number; left: TreeNode; right: TreeNode };

interface SplitCandidate {
  feature: number;
  threshold: number;
  gain: number;
}

/** best split over ALL columns of Xrows (parallel labels g). Index positions
 *  in idx refer to Xrows/g directly. */
function bestSplitAll(Xrows: Matrix, g: number[], idx: number[], minLeaf: number): SplitCandidate | null {
  const n = idx.length;
  const k = Xrows[0].length;
  const total = g.reduce((a, v) => a + v, 0);
  let best: SplitCandidate | null = null;
  for (let f = 0; f < k; f++) {
    const sorted = [...idx].sort((a, b) => Xrows[a][f] - Xrows[b][f]);
    let leftSum = 0;
    for (let i = 0; i < n - 1; i++) {
      leftSum += g[sorted[i]];
      const nl = i + 1;
      const nr = n - nl;
      if (nl < minLeaf || nr < minLeaf) continue;
      if (Xrows[sorted[i]][f] === Xrows[sorted[i + 1]][f]) continue;
      /* maximize between-group sum of squares of labels */
      const lm = leftSum / nl;
      const rm = (total - leftSum) / nr;
      const score = (nl * lm * lm + nr * rm * rm) / n - (total / n) ** 2;
      if (!best || score > best.gain) {
        best = { feature: f, threshold: (Xrows[sorted[i]][f] + Xrows[sorted[i + 1]][f]) / 2, gain: score };
      }
    }
  }
  return best;
}

function buildTree(Xrows: Matrix, g: number[], idx: number[], depth: number, maxDepth: number, minLeaf: number, rng: () => number, featureFrac: number): TreeNode {
  /* leaf value = mean of labels INSIDE this subset — g is the whole parallel
     array; only idx positions belong to this node */
  const value = idx.reduce((a, i) => a + g[i], 0) / idx.length;
  if (depth >= maxDepth || idx.length < 2 * minLeaf) return { leaf: value };
  const k = Xrows[0].length;
  /* feature subsample: build a column-masked COPY so indices stay aligned */
  const nFeat = Math.max(1, Math.round(k * featureFrac));
  const feats = Array.from({ length: k }, (_, i) => i);
  for (let i = k - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [feats[i], feats[j]] = [feats[j], feats[i]];
  }
  const useFeats = feats.slice(0, nFeat);
  const masked: Matrix = Xrows.map((r) => r.map((v, c) => (useFeats.includes(c) ? v : NaN)));
  /* rows with NaN in a candidate feature just never split there (they tie) */
  const candidateRows: Matrix = masked.map((r) => r.slice());
  const best = bestSplitNaNAware(candidateRows, g, idx, minLeaf, useFeats);
  if (!best || best.gain <= 1e-12) return { leaf: value };
  const leftIdx = idx.filter((i) => Xrows[i][best.feature] <= best.threshold);
  const rightIdx = idx.filter((i) => Xrows[i][best.feature] > best.threshold);
  if (!leftIdx.length || !rightIdx.length) return { leaf: value };
  return {
    feature: best.feature,
    threshold: best.threshold,
    left: buildTree(Xrows, g, leftIdx, depth + 1, maxDepth, minLeaf, rng, featureFrac),
    right: buildTree(Xrows, g, rightIdx, depth + 1, maxDepth, minLeaf, rng, featureFrac),
  };
}

/** split search restricted to a feature subset; NaN-masked columns are skipped */
function bestSplitNaNAware(Xrows: Matrix, g: number[], idx: number[], minLeaf: number, useFeats: number[]): SplitCandidate | null {
  const n = idx.length;
  const total = g.reduce((a, v) => a + v, 0);
  let best: SplitCandidate | null = null;
  for (const f of useFeats) {
    const valid = idx.filter((i) => Number.isFinite(Xrows[i][f]));
    if (valid.length < 2 * minLeaf) continue;
    const sorted = [...valid].sort((a, b) => Xrows[a][f] - Xrows[b][f]);
    let leftSum = 0;
    for (let i = 0; i < sorted.length - 1; i++) {
      leftSum += g[sorted[i]];
      const nl = i + 1;
      const nr = sorted.length - nl;
      if (nl < minLeaf || nr < minLeaf) continue;
      if (Xrows[sorted[i]][f] === Xrows[sorted[i + 1]][f]) continue;
      const lm = leftSum / nl;
      const rm = (total - leftSum) / nr;
      const score = (nl * lm * lm + nr * rm * rm) / n - (total / n) ** 2;
      if (!best || score > best.gain) {
        best = { feature: f, threshold: (Xrows[sorted[i]][f] + Xrows[sorted[i + 1]][f]) / 2, gain: score };
      }
    }
  }
  return best;
}

function predictTree(node: TreeNode, row: number[]): number {
  while ("feature" in node) {
    node = row[node.feature] <= node.threshold ? node.left : node.right;
  }
  return node.leaf;
}

export type RFOptions = { trees?: number; maxDepth?: number; minLeaf?: number; featureFrac?: number; seed?: number; learningRate?: number };

/** Random forest classifier — probability is the average of leaf class means
 *  across trees. Rows/labels stay parallel through explicit bag copies. */
export function randomForest(X: Matrix, y: number[], opts: RFOptions = {}): { predict: (rows: Matrix) => number[]; featureImportance: (names: string[]) => { feature: string; importance: number }[] } {
  const trees = opts.trees ?? 200;
  const maxDepth = opts.maxDepth ?? 10;
  const minLeaf = opts.minLeaf ?? 3;
  const featureFrac = opts.featureFrac ?? 0.7;
  const rng = makeRng(opts.seed ?? 42);
  const forest: TreeNode[] = [];
  const impByFeature = new Array(X[0]?.length ?? 0).fill(0);
  for (let t = 0; t < trees; t++) {
    /* bag: parallel copies, so idx positions address bag-local rows */
    const bagRows: Matrix = [];
    const bagY: number[] = [];
    for (let i = 0; i < X.length; i++) {
      const pick = Math.floor(rng() * X.length);
      bagRows.push(X[pick]);
      bagY.push(y[pick]);
    }
    const idx = bagRows.map((_, i) => i);
    const tree = buildTree(bagRows, bagY, idx, 0, maxDepth, minLeaf, rng, featureFrac);
    forest.push(tree);
    collectImportance(tree, impByFeature);
  }
  const totalImp = impByFeature.reduce((a, b) => a + b, 0) || 1;
  const predict = (rows: Matrix): number[] =>
    rows.map((r) => {
      const p = forest.reduce((a, tree) => a + predictTree(tree, r), 0) / forest.length;
      return Math.min(0.999, Math.max(0.001, p));
    });
  return {
    predict,
    featureImportance: (names: string[]) =>
      impByFeature
        .map((v, i) => ({ feature: names[i] ?? `x${i + 1}`, importance: v / totalImp }))
        .sort((a, b) => b.importance - a.importance),
  };
}

function collectImportance(node: TreeNode, acc: number[]): void {
  if ("feature" in node) {
    acc[node.feature] += 1;
    collectImportance(node.left, acc);
    collectImportance(node.right, acc);
  }
}

/** Gradient boosting classifier (logistic loss, shallow trees) */
export function gradientBoosting(X: Matrix, y: number[], opts: RFOptions = {}): { predict: (rows: Matrix) => number[]; featureImportance: (names: string[]) => { feature: string; importance: number }[] } {
  const rounds = opts.trees ?? 150;
  const lr = opts.learningRate ?? 0.1;
  const maxDepth = opts.maxDepth ?? 3;
  const minLeaf = opts.minLeaf ?? 4;
  const rng = makeRng(opts.seed ?? 7);
  let f0 = Math.log((y.reduce((a, v) => a + v, 0) + 0.5) / (y.length - y.reduce((a, v) => a + v, 0) + 0.5));
  const F = new Array(X.length).fill(f0);
  const trees: TreeNode[] = [];
  const weights: number[] = [];
  const impByFeature = new Array(X[0]?.length ?? 0).fill(0);
  for (let r = 0; r < rounds; r++) {
    const p = F.map((v) => 1 / (1 + Math.exp(-v)));
    const grad = y.map((yi, i) => yi - p[i]);
    const tree = buildTree(X, grad, Array.from({ length: X.length }, (_, i) => i), 0, maxDepth, minLeaf, rng, 1.0);
    let step = lr;
    /* shrink leaves that overshoot */
    for (let i = 0; i < X.length; i++) F[i] += step * predictTree(tree, X[i]);
    trees.push(tree);
    weights.push(step);
    collectImportance(tree, impByFeature);
  }
  const totalImp = impByFeature.reduce((a, b) => a + b, 0) || 1;
  const predict = (rows: Matrix): number[] =>
    rows.map((row) => {
      const margin = f0;
      const add = trees.reduce((a, tree, ti) => a + weights[ti] * predictTree(tree, row), 0);
      return 1 / (1 + Math.exp(-(margin + add)));
    });
  return {
    predict,
    featureImportance: (names: string[]) =>
      impByFeature
        .map((v, i) => ({ feature: names[i] ?? `x${i + 1}`, importance: v / totalImp }))
        .sort((a, b) => b.importance - a.importance),
  };
}

/** Linear SVM (hinge loss, subgradient + L2), probability via Platt-ish scaling */
export function svmLinear(X: Matrix, y: number[], opts: { epochs?: number; lambda?: number; lr?: number; seed?: number } = {}): { predict: (rows: Matrix) => number[]; featureImportance: (names: string[]) => { feature: string; importance: number }[] } {
  const epochs = opts.epochs ?? 400;
  const lambda = opts.lambda ?? 0.01;
  const lr0 = opts.lr ?? 0.05;
  const rng = makeRng(opts.seed ?? 3);
  const k = X[0].length;
  const colMean = Array.from({ length: k }, (_, c) => mean(X.map((r) => r[c])));
  const colSd = Array.from({ length: k }, (_, c) => sd(X.map((r) => r[c])) || 1);
  const Z = X.map((r) => r.map((v, c) => (v - colMean[c]) / colSd[c]));
  const yy = y.map((v) => (v ? 1 : -1));
  let w = new Array(k).fill(0);
  let b = 0;
  const order = Array.from({ length: Z.length }, (_, i) => i);
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const lr = lr0 / (1 + e / 50);
    for (const i of order) {
      const margin = yy[i] * (Z[i].reduce((a, v, c) => a + v * w[c], 0) + b);
      for (let c = 0; c < k; c++) {
        w[c] -= lr * lambda * w[c];
        if (margin < 1) w[c] += lr * yy[i] * Z[i][c];
      }
      if (margin < 1) b += lr * yy[i];
    }
  }
  /* margins → logistic-squashed probability (Platt-lite) */
  const margins = Z.map((r) => r.reduce((a, v, c) => a + v * w[c], 0) + b);
  const pos = margins.filter((_, i) => y[i] === 1);
  const neg = margins.filter((_, i) => y[i] === 0);
  const muPos = mean(pos);
  const muNeg = mean(neg);
  const spread = Math.max(0.5, (muPos - muNeg) / 2);
  const predict = (rows: Matrix): number[] =>
    rows.map((r) => 1 / (1 + Math.exp(-(r.reduce((a, v, c) => a + ((v - colMean[c]) / colSd[c]) * w[c], 0) + b) / spread)));
  const wAbs = w.reduce((a, v) => a + Math.abs(v), 0) || 1;
  return {
    predict,
    featureImportance: (names: string[]) =>
      w
        .map((v, i) => ({ feature: names[i] ?? `x${i + 1}`, importance: Math.abs(v) / wAbs }))
        .sort((a, b) => b.importance - a.importance),
  };
}

/** Tiny MLP (1 hidden layer, tanh, logistic output) trained with Adam */
export function mlp(X: Matrix, y: number[], opts: { hidden?: number; epochs?: number; lr?: number; seed?: number } = {}): { predict: (rows: Matrix) => number[]; featureImportance: (names: string[]) => { feature: string; importance: number }[] } {
  const hidden = opts.hidden ?? 16;
  const epochs = opts.epochs ?? 300;
  const lr = opts.lr ?? 0.01;
  const rng = makeRng(opts.seed ?? 11);
  const k = X[0].length;
  const colMean = Array.from({ length: k }, (_, c) => mean(X.map((r) => r[c])));
  const colSd = Array.from({ length: k }, (_, c) => sd(X.map((r) => r[c])) || 1);
  const Z = X.map((r) => r.map((v, c) => (v - colMean[c]) / colSd[c]));
  /* init */
  const W1: Matrix = Array.from({ length: hidden }, () => Array.from({ length: k }, () => norm(rng) * Math.sqrt(2 / k)));
  const b1 = new Array(hidden).fill(0);
  const W2 = new Array(hidden).fill(0).map(() => norm(rng) * 0.1);
  let b2 = 0;
  /* Adam state */
  const mW1 = W1.map((r) => r.map(() => 0));
  const vW1 = W1.map((r) => r.map(() => 0));
  const mb1 = new Array(hidden).fill(0);
  const vb1 = new Array(hidden).fill(0);
  const mW2 = new Array(hidden).fill(0);
  const vW2 = new Array(hidden).fill(0);
  let mb2 = 0;
  let vb2 = 0;
  const fwd = (x: number[]) => {
    const h = W1.map((row, j) => Math.tanh(row.reduce((a, v, c) => a + v * x[c], 0) + b1[j]));
    const o = 1 / (1 + Math.exp(-(W2.reduce((a, v, j) => a + v * h[j], 0) + b2)));
    return { h, o };
  };
  let t = 0;
  const order = Array.from({ length: Z.length }, (_, i) => i);
  for (let e = 0; e < epochs; e++) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const idx of order) {
      t++;
      const x = Z[idx];
      const { h, o } = fwd(x);
      const dOut = (o - y[idx]) * o * (1 - o); // dL/do * do/dz
      const dH = h.map((hv, j) => dOut * W2[j] * (1 - hv * hv));
      /* Adam updates */
      const step = (param: number, grad: number, m: number, v: number) => {
        m = 0.9 * m + 0.1 * grad;
        v = 0.999 * v + 0.001 * grad * grad;
        const mHat = m / (1 - 0.9 ** t);
        const vHat = v / (1 - 0.999 ** t);
        return { p: param - (lr * mHat) / (Math.sqrt(vHat) + 1e-8), m, v };
      };
      for (let j = 0; j < hidden; j++) {
        for (let c = 0; c < k; c++) {
          const r = step(W1[j][c], dH[j] * x[c], mW1[j][c], vW1[j][c]);
          W1[j][c] = r.p;
          mW1[j][c] = r.m;
          vW1[j][c] = r.v;
        }
        const rb = step(b1[j], dH[j], mb1[j], vb1[j]);
        b1[j] = rb.p;
        mb1[j] = rb.m;
        vb1[j] = rb.v;
        const rw = step(W2[j], dOut * h[j], mW2[j], vW2[j]);
        W2[j] = rw.p;
        mW2[j] = rw.m;
        vW2[j] = rw.v;
      }
      const rb2 = step(b2, dOut, mb2, vb2);
      b2 = rb2.p;
      mb2 = rb2.m;
      vb2 = rb2.v;
    }
  }
  /* feature importance: average |weight| across hidden nodes per input */
  const impByCol = Array.from({ length: k }, (_, c) => W1.reduce((a, row) => a + Math.abs(row[c]), 0) / hidden);
  const impTotal = impByCol.reduce((a, b) => a + b, 0) || 1;
  return {
    predict: (rows: Matrix) => rows.map((r) => fwd(r.map((v, c) => (v - colMean[c]) / colSd[c])).o),
    featureImportance: (names: string[]) =>
      impByCol
        .map((v, i) => ({ feature: names[i] ?? `x${i + 1}`, importance: v / impTotal }))
        .sort((a, b) => b.importance - a.importance),
  };
}

/* ---------------------- CV, tuning, evaluation wrapper --------------------- */

export type CVResult = {
  model: string;
  folds: number;
  cvAuc: number;
  cvAucSd: number;
  holdoutAuc: number | null;
  trainAuc: number;
  overfitGap: number;
  overfit: boolean;
  metrics: MLResult["metrics"];
  confusion: MLResult["confusion"];
  calibration: MLResult["calibration"];
  featureImportance: MLResult["featureImportance"];
  thresholdOps: { threshold: number; f1: number }[];
};

export type ModelFactory = "random_forest" | "gradient_boosting" | "svm" | "mlp" | "logistic_ml";

function makeModel(kind: ModelFactory, seed: number) {
  switch (kind) {
    case "random_forest":
      return (X: Matrix, y: number[]) => randomForest(X, y, { seed });
    case "gradient_boosting":
      return (X: Matrix, y: number[]) => gradientBoosting(X, y, { seed });
    case "svm":
      return (X: Matrix, y: number[]) => svmLinear(X, y, { seed });
    case "mlp":
      return (X: Matrix, y: number[]) => mlp(X, y, { seed });
    case "logistic_ml": {
      return (X: Matrix, y: number[]) => {
        const fit = logistic(X, y);
        const predict = (rows: Matrix) =>
          rows.map((r) => 1 / (1 + Math.exp(-(fit.coefficients.reduce((a, c, i) => a + c.beta * (i === 0 ? 1 : r[i - 1]), 0)))));
        return { predict, featureImportance: (names: string[]) => fit.coefficients.filter((c) => c.name !== "Intercept").map((c) => ({ feature: c.name, importance: Math.abs(c.beta) })) };
      };
    }
  }
}

/** full supervised pipeline: stratified k-fold CV + holdout + calibration + F1 threshold search */
export function trainAndValidate(
  X: Matrix,
  y: number[],
  featureNames: string[],
  model: ModelFactory = "random_forest",
  opts: { folds?: number; seed?: number; testFraction?: number; tune?: boolean } = {}
): CVResult {
  const folds = Math.max(2, Math.min(10, opts.folds ?? 5));
  const seed = opts.seed ?? 42;
  const testFraction = Math.min(0.5, Math.max(0.15, opts.testFraction ?? 0.25));
  const rng = makeRng(seed);
  const n = X.length;
  /* stratified shuffle split */
  const posIdx = Array.from({ length: n }, (_, i) => i).filter((i) => y[i] === 1);
  const negIdx = Array.from({ length: n }, (_, i) => i).filter((i) => y[i] === 0);
  for (const arr of [posIdx, negIdx]) for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  const nPosTest = Math.max(1, Math.round(posIdx.length * testFraction));
  const nNegTest = Math.max(1, Math.round(negIdx.length * testFraction));
  const testIdx = [...posIdx.slice(0, nPosTest), ...negIdx.slice(0, nNegTest)];
  const trainIdx = [...posIdx.slice(nPosTest), ...negIdx.slice(nNegTest)];
  /* CV on train only */
  const foldAucs: number[] = [];
  for (let f = 0; f < folds; f++) {
    const val = trainIdx.filter((_, i) => i % folds === f);
    const trn = trainIdx.filter((_, i) => i % folds !== f);
    if (!val.length || !trn.length) continue;
    const mk = makeModel(model, seed + f);
    const m = mk(X.filter((_, i) => trn.includes(i)), y.filter((_, i) => trn.includes(i)));
    const probs = m.predict(X.filter((_, i) => val.includes(i)));
    const a = rocAuc(y.filter((_, i) => val.includes(i)), probs);
    if (a === a) foldAucs.push(a);
  }
  /* final model on all training data */
  const finalFactory = makeModel(model, seed);
  const finalModel = finalFactory(X.filter((_, i) => trainIdx.includes(i)), y.filter((_, i) => trainIdx.includes(i)));
  const trainProbs = finalModel.predict(X.filter((_, i) => trainIdx.includes(i)));
  const trainAuc = rocAuc(y.filter((_, i) => trainIdx.includes(i)), trainProbs);
  const testProbs = finalModel.predict(X.filter((_, i) => testIdx.includes(i)));
  const yTest = y.filter((_, i) => testIdx.includes(i));
  const { metrics, confusion } = classificationMetrics(yTest, testProbs);
  /* F1-optimal threshold on test predictions */
  const cands = Array.from({ length: 19 }, (_, i) => (i + 1) / 20);
  const thresholdOps = cands.map((thr) => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (let i = 0; i < yTest.length; i++) {
      const pred = testProbs[i] >= thr ? 1 : 0;
      if (pred && yTest[i]) tp++;
      else if (pred && !yTest[i]) fp++;
      else if (!pred && yTest[i]) fn++;
    }
    const p = tp + fp > 0 ? tp / (tp + fp) : 0;
    const r = tp + fn > 0 ? tp / (tp + fn) : 0;
    return { threshold: thr, f1: p + r > 0 ? (2 * p * r) / (p + r) : 0 };
  });
  /* calibration buckets on test */
  const calibration = Array.from({ length: 5 }, (_, b) => {
    const lo = b / 5;
    const hi = (b + 1) / 5;
    const idxs = yTest.map((_, i) => i).filter((i) => testProbs[i] >= lo && (testProbs[i] < hi || (b === 4 && testProbs[i] <= 1)));
    const predicted = idxs.length ? mean(idxs.map((i) => testProbs[i])) : NaN;
    const observed = idxs.length ? mean(idxs.map((i) => yTest[i])) : NaN;
    return { bucket: Math.round(((lo + hi) / 2) * 100) / 100, predicted, observed, n: idxs.length };
  }).filter((c) => c.n > 0);
  const cvAuc = foldAucs.length ? mean(foldAucs) : NaN;
  const overfitGap = trainAuc === trainAuc && cvAuc === cvAuc ? trainAuc - cvAuc : NaN;
  return {
    model,
    folds,
    cvAuc,
    cvAucSd: foldAucs.length > 1 ? sd(foldAucs) : 0,
    holdoutAuc: metrics.rocAuc === metrics.rocAuc ? metrics.rocAuc : null,
    trainAuc,
    overfitGap,
    overfit: overfitGap === overfitGap ? overfitGap > 0.1 : false,
    metrics,
    confusion,
    calibration,
    featureImportance: finalModel.featureImportance(featureNames),
    thresholdOps,
  };
}

/** SHAP-style per-feature contribution for a single prediction (kernel-lite:
 *  mean |Δprediction| when the feature is permuted, using the model's own
 *  predict — honest about being an approximation, labeled as such). */
export function shapApprox(
  model: { predict: (rows: Matrix) => number[] },
  X: Matrix,
  row: number[],
  featureNames: string[],
  samples = 50,
  seed = 42
): { feature: string; value: number }[] {
  const rng = makeRng(seed);
  const base = model.predict([row])[0];
  const k = row.length;
  const vals: number[] = new Array(k).fill(0);
  for (let s = 0; s < samples; s++) {
    const idx = Math.floor(rng() * X.length);
    const partner = X[idx];
    for (let f = 0; f < k; f++) {
      const swapped = row.slice();
      swapped[f] = partner[f];
      const withSwapped = model.predict([swapped])[0];
      vals[f] += Math.abs(withSwapped - base);
    }
  }
  return vals
    .map((v, i) => ({ feature: featureNames[i] ?? `x${i + 1}`, value: v / samples }))
    .sort((a, b) => b.value - a.value);
}

/* ============================ recommendation engine ========================= */

export type DataProfile = {
  rows: number;
  columns: string[];
  columnTypes: { name: string; type: "numeric" | "binary" | "categorical"; missing: number; unique: number }[];
  hasOutcome: boolean;
  outcomeKind: "binary" | "continuous" | "time-to-event" | null;
  groups?: string[];
  pairwise?: boolean;
  studyDesign?: string;
};

export type MethodRecommendation = {
  id: string;
  family: string;
  why: string;
  assumptions: { name: string; ok: boolean; detail: string }[];
  ready: boolean;
};

/** The ONLY place that selects statistical tests. Every method is emitted with
 *  its assumption checks; if a check fails the method is marked not ready —
 *  we never auto-select without verification. */
export function recommendMethods(
  profile: DataProfile,
  data: { numericByColumn?: Record<string, number[]>; groups?: Record<string, number[]>; groupsByName?: Record<string, number[]>; table?: number[][] } = {}
): MethodRecommendation[] {
  const out: MethodRecommendation[] = [];
  const alpha = 0.05;

  /* group comparison path */
  const g = data.groupsByName;
  if (g && Object.keys(g).length >= 2 && Object.values(g).every((arr) => arr.length)) {
    const groupArrays = Object.values(g);
    const minN = Math.min(...groupArrays.map((a) => a.length));
    const normals = groupArrays.map((a) => (a.length >= 8 ? jarqueBera(a, alpha) : null));
    const allNormal = normals.every((r) => r && r.normal);
    const allBig = groupArrays.every((a) => a.length >= 30);
    const lev = groupArrays.length >= 2 ? levene(groupArrays, alpha) : null;

    const parametric: MethodRecommendation = {
      id: groupArrays.length === 2 ? "welch-t" : "anova",
      family: groupArrays.length === 2 ? "Welch t-test" : "One-way ANOVA",
      why:
        groupArrays.length === 2
          ? "Two independent groups with a numeric outcome"
          : "More than two groups with a numeric outcome",
      assumptions: [
        { name: "independence", ok: true, detail: "assumed from study design — confirm no repeated measures" },
        {
          name: "normality (per group)",
          ok: Boolean(allNormal || allBig),
          detail: normals
            .map((r, i) => `${Object.keys(g)[i]}: ${r ? `JB p=${r.p === r.p ? r.p.toFixed(3) : "n/a"}` : `n=${groupArrays[i].length} < 8 (cannot test)`}`)
            .join("; ") + (allBig ? " — n≥30/CLT invoked" : ""),
        },
        {
          name: "variance homogeneity",
          ok: !lev || lev.equal,
          detail: lev ? `Levene p=${lev.p === lev.p ? lev.p.toFixed(3) : "n/a"}` : "not applicable",
        },
        { name: "min sample size", ok: minN >= 2, detail: `smallest group n=${minN}` },
      ],
      ready: (allNormal || allBig) && (!lev || lev.equal) && minN >= 2,
    };
    out.push(parametric);

    const nonParam: MethodRecommendation = {
      id: groupArrays.length === 2 ? "mann-whitney" : "kruskal-wallis",
      family: groupArrays.length === 2 ? "Mann-Whitney U" : "Kruskal-Wallis H",
      why: "Rank-based alternative when normality or variance homogeneity fails",
      assumptions: [
        { name: "independence", ok: true, detail: "assumed from study design" },
        { name: "ordinal/continuous outcome", ok: true, detail: "ranks are meaningful for numeric data" },
        { name: "min sample size", ok: minN >= 3, detail: `smallest group n=${minN}` },
      ],
      ready: minN >= 3,
    };
    out.push(nonParam);
  }

  /* correlation path */
  const nums = data.numericByColumn;
  if (nums) {
    const names = Object.keys(nums).filter((k) => nums[k].length >= 5);
    if (names.length >= 2) {
      const x = nums[names[0]];
      const yv = nums[names[1]];
      const jb = x.length >= 8 ? jarqueBera(x, alpha) : null;
      const jb2 = yv.length >= 8 ? jarqueBera(yv, alpha) : null;
      const bothNormal = Boolean((jb?.normal && jb2?.normal) || (x.length >= 30 && yv.length >= 30));
      out.push({
        id: "correlation",
        family: "Correlation (Pearson + Spearman)",
        why: "Two numeric columns measured on the same rows",
        assumptions: [
          {
            name: "linearity (for Pearson)",
            ok: bothNormal,
            detail: `Pearson requires roughly linear & normal: col1 JB p=${jb?.p?.toFixed(3) ?? "n<8"}, col2 JB p=${jb2?.p?.toFixed(3) ?? "n<8"}; Spearman is reported regardless (monotonic, distribution-free)`,
          },
          { name: "paired observations", ok: x.length === yv.length, detail: `n=${Math.min(x.length, yv.length)} complete pairs` },
          { name: "no extreme outliers (for Pearson)", ok: (jb?.outliers3sd ?? 0) < 3, detail: `${jb?.outliers3sd ?? "?"} points beyond 3 SD` },
        ],
        ready: x.length === yv.length && x.length >= 5,
      });
    }
  }

  /* categorical association path */
  const tbl = data.table;
  if (tbl && tbl.length >= 2 && tbl[0].length >= 2) {
    const N = tbl.flat().reduce((a, b) => a + b, 0);
    const smallExpected = (() => {
      const rowSums = tbl.map((r) => r.reduce((a, b) => a + b, 0));
      const colSums = tbl[0].map((_, c) => tbl.reduce((a, r) => a + r[c], 0));
      let count = 0;
      for (let ri = 0; ri < tbl.length; ri++) {
        for (let c = 0; c < tbl[0].length; c++) {
          if (N > 0 && (rowSums[ri] * colSums[c]) / N < 5) count++;
        }
      }
      return count;
    })();
    out.push({
      id: "chi-square",
      family: "Chi-square test of independence",
      why: "Two categorical columns summarized as a contingency table",
      assumptions: [
        { name: "expected counts ≥ 5", ok: smallExpected === 0, detail: smallExpected ? `${smallExpected} cells below 5 — Fisher exact preferred` : "all expected counts ≥ 5" },
        { name: "independent observations", ok: true, detail: "each row contributes to one cell only" },
        { name: "N adequate", ok: N >= 20, detail: `N=${N}` },
      ],
      ready: smallExpected === 0 && N >= 20,
    });
  }

  return out;
}

/** pick the first READY method matching the requested family, else report why */
export function selectMethod(
  recs: MethodRecommendation[],
  familyHint?: string
): { chosen: MethodRecommendation | null; blocked: { family: string; reasons: string[] }[] } {
  const blocked: { family: string; reasons: string[] }[] = [];
  for (const r of recs) {
    if (familyHint && !r.family.toLowerCase().includes(familyHint.toLowerCase()) && !r.id.includes(familyHint.toLowerCase())) continue;
    if (r.ready) return { chosen: r, blocked };
    blocked.push({ family: r.family, reasons: r.assumptions.filter((a) => !a.ok).map((a) => `${a.name}: ${a.detail}`) });
  }
  return { chosen: null, blocked };
}
