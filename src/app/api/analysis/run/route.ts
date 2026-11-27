import { NextRequest, NextResponse } from "next/server";
import { chatAI, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";
import {
  describe,
  jarqueBera,
  levene,
  welchT,
  mannWhitney,
  kruskalWallis,
  anova as anovaFn,
  chiSquare,
  correlation,
  benjaminiHochberg,
  ols,
  logistic,
  pca,
  kmeans,
  metaAnalysis,
  trainAndValidate,
  recommendMethods,
  type DataProfile,
  type MethodRecommendation,
} from "@/lib/stats-engine";

export const maxDuration = 120;

/* --------------------------------------------------------------- payload -- */

type AnalysisBody = {
  objective?: string;
  dataset?: {
    name?: string;
    columns?: { name: string; type?: string; values?: (number | null)[] }[];
    rows?: Record<string, number | string | null>[];
    outcome?: string;
    groupColumn?: string;
    timeColumn?: string;
    eventColumn?: string;
  };
  metaStudies?: { study: string; effect: number; se: number }[];
  metaModel?: "fixed" | "random";
  ml?: {
    features?: string[];
    target?: string;
    model?: "random_forest" | "gradient_boosting" | "svm" | "mlp" | "logistic_ml";
    folds?: number;
  };
  request?: "auto" | "describe" | "compare-groups" | "correlate" | "regress" | "logistic" | "chi-square" | "pca" | "cluster" | "meta" | "ml";
};

type NumericCol = { name: string; values: number[] };

function toNumbers(v: (number | string | null | undefined)[] | undefined): number[] {
  if (!v) return [];
  const out: number[] = [];
  for (const x of v) {
    if (typeof x === "number" && Number.isFinite(x)) out.push(x);
    else if (typeof x === "string") {
      const n = Number(x.trim());
      if (Number.isFinite(n) && x.trim() !== "") out.push(n);
    }
  }
  return out;
}

/* ---------------------------------------------------------------- route --- */

/** POST — MODULE 8 scientific analysis engine.
 *  Pipeline: profile → recommendMethods (assumption checks FIRST — nothing is
 *  auto-selected without them) → execute with the verified stats engine →
 *  AI writes the interpretation. All numbers come from the engine, never AI. */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as AnalysisBody;
    const sessionUser = await maybeUser(req);
    const objective = (body.objective ?? "").trim() || "unspecified";
    if (!body.dataset && !body.metaStudies) {
      return NextResponse.json({ error: "dataset (columns/rows) or metaStudies required" }, { status: 400 });
    }

    /* ---------- 1. profile the data ---------- */
    const cols: NumericCol[] = [];
    const catCols: { name: string; levels: string[] }[] = [];
    const rawCols = body.dataset?.columns ?? [];
    for (const c of rawCols) {
      const nums = toNumbers(c.values);
      if (nums.length >= 3) cols.push({ name: c.name, values: nums });
      else if (c.values) {
        const levels = [...new Set(c.values.filter((v) => v != null).map((v) => String(v)))];
        if (levels.length > 0 && levels.length <= 12) catCols.push({ name: c.name, levels });
      }
    }
    const rows = body.dataset?.rows ?? [];
    if (rows.length && !cols.length) {
      /* rows-mode: derive numeric columns from row objects */
      const keys = [...new Set(rows.flatMap((r) => Object.keys(r)))];
      for (const k of keys) {
        const nums = toNumbers(rows.map((r) => r[k]));
        if (nums.length >= 3) cols.push({ name: k, values: nums });
        else {
          const levels = [...new Set(rows.map((r) => r[k]).filter((v) => v != null).map((v) => String(v)))];
          if (levels.length > 0 && levels.length <= 12) catCols.push({ name: k, levels });
        }
      }
    }

    const outcomeName = body.dataset?.outcome ?? body.ml?.target ?? "";
    const groupColName = body.dataset?.groupColumn ?? "";
    const profile: DataProfile = {
      rows: Math.max(cols[0]?.values.length ?? 0, rows.length),
      columns: [...cols.map((c) => c.name), ...catCols.map((c) => c.name)],
      columnTypes: [
        ...cols.map((c) => ({ name: c.name, type: "numeric" as const, missing: 0, unique: new Set(c.values).size })),
        ...catCols.map((c) => ({ name: c.name, type: "categorical" as const, missing: 0, unique: c.levels.length })),
      ],
      hasOutcome: Boolean(outcomeName && cols.some((c) => c.name === outcomeName)),
      outcomeKind: outcomeName && cols.some((c) => c.name === outcomeName) ? "continuous" : null,
      studyDesign: body.request === "ml" ? "predictive" : "exploratory",
    };

    /* ---------- 2. recommendations with assumption gates ---------- */
    const groupsByName: Record<string, number[]> | undefined = (() => {
      if (!groupColName) return undefined;
      const gc = catCols.find((c) => c.name === groupColName) ?? catCols[0];
      const numericOutcome = cols.find((c) => c.name === outcomeName) ?? cols[0];
      if (!gc || !numericOutcome) return undefined;
      const byGroup: Record<string, number[]> = {};
      if (rows.length) {
        for (const r of rows) {
          const g = String(r[groupColName] ?? r[gc.name] ?? "");
          const v = r[numericOutcome.name];
          const n = typeof v === "number" ? v : Number(v);
          if (!g || !Number.isFinite(n)) continue;
          (byGroup[g] ??= []).push(n);
        }
      } else {
        /* column-aligned fallback: pair group column values with outcome column */
        const gvals = rawCols.find((c) => c.name === groupColName)?.values ?? [];
        gvals.forEach((g, i) => {
          const n = numericOutcome.values[i];
          if (g != null && n != null) (byGroup[String(g)] ??= []).push(n);
        });
      }
      const useable = Object.fromEntries(Object.entries(byGroup).filter(([, arr]) => arr.length >= 3));
      return Object.keys(useable).length ? useable : undefined;
    })();

    const table: number[][] | undefined = (() => {
      if (catCols.length < 2) return undefined;
      /* build a 2×k contingency table for the first two categorical columns */
      const a = catCols[0];
      const b = catCols[1];
      const table2 = a.levels.map((al) =>
        b.levels.map((bl) => rows.filter((r) => String(r[a.name]) === al && String(r[b.name]) === bl).length || 0)
      );
      return table2.some((r) => r.some((v) => v > 0)) ? table2 : undefined;
    })();

    const recs = recommendMethods(
      profile,
      {
        numericByColumn: Object.fromEntries(cols.map((c) => [c.name, c.values])),
        groupsByName,
        table,
      }
    );

    /* ---------- 3. execute what the data supports ---------- */
    const results: Record<string, unknown> = {};
    const executed: string[] = [];
    const skipped: { method: string; reasons: string[] }[] = [];

    /* descriptive statistics — always */
    results.descriptive = cols.slice(0, 12).map((c) => ({ column: c.name, ...describe(c.values) }));
    executed.push("descriptive");

    /* normality per numeric column */
    const normality = cols.slice(0, 8).map((c) => {
      const jb = jarqueBera(c.values);
      return { column: c.name, jbStat: jb.statistic, p: jb.p, normal: jb.normal, skew: jb.skewness, kurt: jb.kurtosis };
    });
    if (normality.length) {
      results.normality = normality;
      executed.push("normality (Jarque-Bera)");
    }

    /* group comparison */
    if (groupsByName) {
      const groupArrays = Object.values(groupsByName);
      const names = Object.keys(groupsByName);
      const param = recs.find((r) => r.id === "welch-t" || r.id === "anova");
      if (param && param.ready) {
        if (groupArrays.length === 2) {
          results.groupTest = { ...welchT(groupArrays[0], groupArrays[1]), groups: names, levene: levene(groupArrays) };
        } else {
          results.groupTest = { ...anovaFn(groupArrays), groups: names, levene: levene(groupArrays), kruskalWallis: kruskalWallis(groupArrays) };
        }
        executed.push(param.family);
      } else {
        results.groupTest = {
          ...(groupArrays.length === 2 ? mannWhitney(groupArrays[0], groupArrays[1]) : kruskalWallis(groupArrays)),
          groups: names,
          note: "parametric test skipped — assumptions failed; non-parametric reported",
        };
        executed.push(groupArrays.length === 2 ? "Mann-Whitney U" : "Kruskal-Wallis H");
        if (param) skipped.push({ method: param.family, reasons: param.assumptions.filter((a) => !a.ok).map((a) => `${a.name}: ${a.detail}`) });
      }
    }

    /* correlations with BH correction */
    if (cols.length >= 2) {
      const pairs: { a: string; b: string; r: number; p: number; method: string }[] = [];
      for (let i = 0; i < Math.min(cols.length, 6); i++) {
        for (let j = i + 1; j < Math.min(cols.length, 6); j++) {
          const n = Math.min(cols[i].values.length, cols[j].values.length);
          if (n < 5) continue;
          const c = correlation(cols[i].values.slice(0, n), cols[j].values.slice(0, n));
          if (c.r === c.r) pairs.push({ a: cols[i].name, b: cols[j].name, r: c.r, p: c.p, method: c.method });
        }
      }
      if (pairs.length) {
        const bh = benjaminiHochberg(pairs.map((p) => p.p));
        results.correlations = pairs.map((p, i) => ({ ...p, q: bh[i].q, significant: bh[i].significant }));
        executed.push("correlations (Pearson+Spearman, BH-corrected)");
      }
    }

    /* regression paths */
    const outcomeCol = cols.find((c) => c.name === outcomeName) ?? (cols.length && body.request === "regress" ? cols[cols.length - 1] : undefined);
    if (outcomeCol && body.request !== "ml") {
      const predictors = cols.filter((c) => c.name !== outcomeCol.name).slice(0, 5);
      if (predictors.length && outcomeCol.values.length >= predictors.length + 2) {
        const n = Math.min(outcomeCol.values.length, ...predictors.map((p) => p.values.length));
        const X = Array.from({ length: n }, (_, i) => predictors.map((p) => p.values[i]));
        const yv = outcomeCol.values.slice(0, n);
        const uniq = new Set(yv).size;
        if (uniq === 2 && yv.every((v) => v === 0 || v === 1)) {
          results.logistic = logistic(X, yv, predictors.map((p) => p.name));
          executed.push("logistic regression (IRLS)");
        } else {
          results.ols = ols(X, yv, predictors.map((p) => p.name));
          executed.push("OLS regression");
        }
      }
    }

    /* unsupervised */
    if (cols.length >= 3 && (body.request === "pca" || body.request === "cluster" || body.request === "auto")) {
      const n = Math.min(...cols.slice(0, 6).map((c) => c.values.length));
      if (n >= 10) {
        const X = Array.from({ length: n }, (_, i) => cols.slice(0, 6).map((c) => c.values[i]));
        results.pca = pca(X);
        executed.push("PCA");
        if (body.request === "cluster") {
          results.kmeans = kmeans(X, Math.min(4, Math.max(2, Math.round(Math.sqrt(n / 2)))));
          executed.push("k-means");
        }
      }
    }

    /* chi-square */
    if (table && (body.request === "chi-square" || body.request === "auto")) {
      const rec = recs.find((r) => r.id === "chi-square");
      results.chiSquare = { ...chiSquare(table), table };
      executed.push("chi-square");
      if (rec && !rec.ready) {
        skipped.push({ method: "chi-square (assumptions)", reasons: rec.assumptions.filter((a) => !a.ok).map((a) => `${a.name}: ${a.detail}`) });
      }
    }

    /* meta-analysis */
    if (body.metaStudies && body.metaStudies.length >= 2) {
      results.meta = metaAnalysis(
        body.metaStudies.filter((s) => Number.isFinite(s.effect) && Number.isFinite(s.se) && s.se > 0),
        body.metaModel ?? "random"
      );
      executed.push(`meta-analysis (${(results.meta as { model: string }).model})`);
    }

    /* ML — only when explicitly requested or objective says predict */
    const wantsML = body.request === "ml" || Boolean(body.ml?.target ?? body.ml?.features?.length);
    if (wantsML) {
      const featureNames = (body.ml?.features ?? cols.filter((c) => c.name !== outcomeName).map((c) => c.name)).slice(0, 8);
      const targetName = body.ml?.target ?? outcomeName ?? cols[cols.length - 1]?.name;
      const target = cols.find((c) => c.name === targetName);
      if (target) {
        const binary = target.values.every((v) => v === 0 || v === 1) ? target.values : undefined;
        if (binary) {
          const feats = featureNames.map((fn) => cols.find((c) => c.name === fn)).filter((c): c is NumericCol => Boolean(c));
          if (feats.length >= 1) {
            const n = Math.min(binary.length, ...feats.map((f) => f.values.length));
            if (n >= 15) {
              const X = Array.from({ length: n }, (_, i) => feats.map((f) => f.values[i]));
              results.ml = trainAndValidate(X, binary.slice(0, n), feats.map((f) => f.name), body.ml?.model ?? "random_forest", {
                folds: body.ml?.folds ?? 5,
              });
              executed.push(`ML (${(results.ml as { model: string }).model}) with CV + holdout`);
            } else {
              skipped.push({ method: "ML", reasons: [`n=${n} < 15 — too few rows for a validated model`] });
            }
          }
        } else {
          skipped.push({ method: "ML", reasons: ["target is not binary 0/1 — only classification is supported here"] });
        }
      }
    }

    /* ---------- 4. AI interpretation (numbers already fixed by the engine) --- */
    const compact = JSON.stringify({ objective, executed, skipped, results: pruneResults(results) }).slice(0, 6000);
    const interpretation = await chatAI(
      [
        {
          role: "system",
          content:
            "You are the interpretation layer of a scientific analysis engine. The statistics were computed deterministically by the engine — your job is ONLY to explain them: what was tested, what the numbers mean for the objective, which assumptions gated which method, and what the analysis cannot conclude. Use the exact numbers provided; never recompute, never invent values, and never recommend a test the engine marked as skipped.",
        },
        { role: "user", content: `Objective: ${objective}\nEngine output (JSON):\n${compact}` },
      ],
      {
        maxTokens: 900,
        userId: sessionUser?.id,
        action: "analysis-run",
        detail: objective,
        preferredModel: sessionUser?.preferredModel,
        bodyFlags: body,
      }
    );

    return NextResponse.json({
      profile: {
        ...profile,
        outcome: outcomeName || null,
        groupColumn: groupColName || null,
        numericColumns: cols.length,
        categoricalColumns: catCols.length,
      },
      recommendations: recs,
      executed,
      skipped,
      results,
      interpretation: interpretation?.text?.trim() || "",
    });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Analysis failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/* keep the AI payload readable: cap giant arrays */
function pruneResults(results: Record<string, unknown>): Record<string, unknown> {
  const clone: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(results)) {
    if (Array.isArray(v)) {
      clone[k] = v.slice(0, 12);
    } else if (v && typeof v === "object") {
      const obj = v as Record<string, unknown>;
      const inner: Record<string, unknown> = {};
      for (const [kk, vv] of Object.entries(obj)) {
        inner[kk] = Array.isArray(vv) ? (vv as unknown[]).slice(0, 12) : vv;
      }
      clone[k] = inner;
    } else {
      clone[k] = v;
    }
  }
  return clone;
}

export type { MethodRecommendation };
