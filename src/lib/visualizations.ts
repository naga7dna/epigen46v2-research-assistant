/**
 * Shared SVG visualization engine — produces self-contained <svg> strings
 * (inline styles only, no external deps) that work in:
 *   - the Write rich-text editor (inserted as a figure)
 *   - pipeline Output HTML/DOC downloads
 *   - the standalone workspace HTML export (server-side, via a mirror below)
 *
 * Everything is computed from real data: papers (year/source/citations),
 * screening status, comparison cells (numeric extraction) and the topic map.
 */

import type { CompareTableData, MindMapData } from "./types";

/* -------------------------------------------------------------------------- */
/*  helpers                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Read one comparison cell. cells are keyed by column.id (c1-sample-size),
 * NOT by the human column name — every consumer must go through this helper
 * or the exported tables come out full of "—".
 */
export function cellValue(
  row: { cells: Record<string, string> },
  col: { id?: string; name: string }
): string {
  const v =
    (col.id != null && row.cells[col.id] != null ? row.cells[col.id] : undefined) ??
    row.cells[col.name] ??
    row.cells[col.name.toLowerCase()] ??
    row.cells[
      Object.keys(row.cells).find(
        (k) => k.toLowerCase().replace(/[^a-z0-9]/g, "") === col.name.toLowerCase().replace(/[^a-z0-9]/g, "")
      ) ?? ""
    ];
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s || "—";
}

export type VizPaper = {
  title: string;
  year?: number | null;
  source?: string | null;
  citationCount?: number | null;
  screenStatus?: string | null;
};

const C = {
  blue: "#2563EB",
  blueSoft: "#DBEAFE",
  teal: "#0D9488",
  tealSoft: "#CCFBF1",
  amber: "#F59E0B",
  amberSoft: "#FEF3C7",
  violet: "#7C3AED",
  violetSoft: "#EDE9FE",
  rose: "#E11D48",
  roseSoft: "#FFE4E6",
  slate: "#475569",
  line: "#E2E8F0",
  text: "#0F172A",
  faint: "#94A3B8",
  paper: "#FFFFFF",
};

function esc(s: string): string {
  return (s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function wrap(inner: string, w: number, h: number, title: string, subtitle = ""): string {
  return `<figure class="epi-viz" style="margin:22px 0;">
<svg viewBox="0 0 ${w} ${h}" width="100%" style="max-width:${w}px;display:block;background:${C.paper};border:1px solid ${C.line};border-radius:14px;" role="img" aria-label="${esc(title)}" xmlns="http://www.w3.org/2000/svg">
${inner}
</svg>
<figcaption style="font:600 12px/1.4 -apple-system,'Segoe UI',Roboto,sans-serif;color:${C.faint};margin-top:6px;">${esc(title)}${subtitle ? ` — ${esc(subtitle)}` : ""}</figcaption>
</figure>`;
}

function labelStyle(size = 11, weight = 600, fill = C.slate): string {
  return `font:${weight} ${size}px -apple-system,'Segoe UI',Roboto,sans-serif;fill:${fill};`;
}

/* -------------------------------------------------------------------------- */
/*  1. papers per year (bar chart)                                             */
/* -------------------------------------------------------------------------- */

export function chartPapersByYear(papers: VizPaper[]): string {
  const rows = papers.filter((p) => p.year && p.year > 1900 && p.year <= new Date().getFullYear() + 1);
  if (rows.length === 0) return "";
  const byYear = new Map<number, number>();
  for (const p of rows) byYear.set(p.year!, (byYear.get(p.year!) ?? 0) + 1);
  const years = [...byYear.keys()].sort((a, b) => a - b).slice(-15);
  const max = Math.max(1, ...years.map((y) => byYear.get(y)!));

  const W = 720;
  const H = 300;
  const L = 46;
  const R = 16;
  const T = 30;
  const B = 44;
  const cw = (W - L - R) / Math.max(1, years.length);
  const bw = Math.min(46, cw * 0.62);

  let s = `<text x="${L}" y="18" style="${labelStyle(13, 700, C.text)}">Papers per year</text>
<text x="${W - R}" y="18" text-anchor="end" style="${labelStyle(11, 500, C.faint)}">${rows.length} dated papers</text>`;
  for (let gy = 0; gy <= 4; gy++) {
    const v = Math.round((max / 4) * gy);
    const yLine = H - B - ((H - T - B) * gy) / 4;
    s += `<line x1="${L}" y1="${yLine}" x2="${W - R}" y2="${yLine}" stroke="${gy === 0 ? C.slate : C.line}" stroke-width="${gy === 0 ? 1.2 : 1}"/>
<text x="${L - 8}" y="${yLine + 4}" text-anchor="end" style="${labelStyle(10, 500, C.faint)}">${v}</text>`;
  }
  years.forEach((yr, i) => {
    const v = byYear.get(yr)!;
    const hgt = ((H - T - B) * v) / max;
    const x = L + cw * i + (cw - bw) / 2;
    const yBar = H - B - hgt;
    s += `<rect x="${x.toFixed(1)}" y="${yBar.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, hgt).toFixed(1)}" rx="5" fill="${C.blue}" opacity="0.92"/>
<text x="${(x + bw / 2).toFixed(1)}" y="${(yBar - 6).toFixed(1)}" text-anchor="middle" style="${labelStyle(11, 700, C.blue)}">${v}</text>
<text x="${(x + bw / 2).toFixed(1)}" y="${H - B + 16}" text-anchor="middle" style="${labelStyle(10)}">${yr}</text>`;
  });
  return wrap(s, W, H, "Papers per year", `${rows.length} papers with publication dates`);
}

/* -------------------------------------------------------------------------- */
/*  2. sources donut                                                          */
/* -------------------------------------------------------------------------- */

export function chartSources(papers: VizPaper[]): string {
  const bySrc = new Map<string, number>();
  for (const p of papers) {
    const k = (p.source ?? "Other").trim() || "Other";
    bySrc.set(k, (bySrc.get(k) ?? 0) + 1);
  }
  const entries = [...bySrc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (entries.length === 0) return "";
  const total = entries.reduce((a, e) => a + e[1], 0);
  const palette = [C.blue, C.teal, C.violet, C.amber, C.rose, C.slate];

  const W = 720;
  const H = 280;
  const cx = 150;
  const cy = H / 2;
  const R = 100;
  const r = 62;

  let s = `<text x="24" y="22" style="${labelStyle(13, 700, C.text)}">Sources</text>`;
  let acc = -Math.PI / 2;
  entries.forEach(([name, count], i) => {
    const frac = count / total;
    const a1 = acc + frac * Math.PI * 2;
    const large = frac > 0.5 ? 1 : 0;
    const p0 = [cx + R * Math.cos(acc), cy + R * Math.sin(acc)];
    const p1 = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)];
    const q1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
    const q0 = [cx + r * Math.cos(acc), cy + r * Math.sin(acc)];
    s += `<path d="M ${p0[0].toFixed(1)} ${p0[1].toFixed(1)} A ${R} ${R} 0 ${large} 1 ${p1[0].toFixed(1)} ${p1[1].toFixed(1)} L ${q1[0].toFixed(1)} ${q1[1].toFixed(1)} A ${r} ${r} 0 ${large} 0 ${q0[0].toFixed(1)} ${q0[1].toFixed(1)} Z" fill="${palette[i % palette.length]}" opacity="0.95"/>`;
    acc = a1;
  });
  s += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" style="${labelStyle(24, 800, C.text)}">${total}</text>
<text x="${cx}" y="${cy + 16}" text-anchor="middle" style="${labelStyle(10, 600, C.faint)}">papers</text>`;
  const lx = 300;
  entries.forEach(([name, count], i) => {
    const y = 58 + i * 34;
    s += `<rect x="${lx}" y="${y}" width="12" height="12" rx="3" fill="${palette[i % palette.length]}"/>
<text x="${lx + 20}" y="${y + 10}" style="${labelStyle(12, 600, C.text)}">${esc(name)}</text>
<text x="${W - 24}" y="${y + 10}" text-anchor="end" style="${labelStyle(12, 700, C.slate)}">${count}</text>`;
  });
  return wrap(s, W, H, "Papers by source", `${entries.length} sources`);
}

/* -------------------------------------------------------------------------- */
/*  3. screening donut                                                        */
/* -------------------------------------------------------------------------- */

export type ScreenCounts = { included: number; maybe: number; excluded: number; unscreened: number };

export function chartScreening(counts: ScreenCounts): string {
  const total = counts.included + counts.maybe + counts.excluded + counts.unscreened;
  if (total === 0) return "";
  const W = 720;
  const H = 280;
  const cx = 150;
  const cy = H / 2;
  const R = 100;
  const r = 62;
  const segs = [
    { label: "Included", v: counts.included, color: "#10B981" },
    { label: "Maybe", v: counts.maybe, color: C.amber },
    { label: "Excluded", v: counts.excluded, color: C.rose },
    { label: "Unscreened", v: counts.unscreened, color: C.faint },
  ];

  let s = `<text x="24" y="22" style="${labelStyle(13, 700, C.text)}">AI screening outcome</text>`;
  let acc = -Math.PI / 2;
  for (const g of segs) {
    if (g.v === 0) continue;
    const frac = g.v / total;
    if (frac <= 0) continue;
    const a1 = acc + frac * Math.PI * 2;
    const large = frac > 0.5 ? 1 : 0;
    const p0 = [cx + R * Math.cos(acc), cy + R * Math.sin(acc)];
    const p1 = [cx + R * Math.cos(a1), cy + R * Math.sin(a1)];
    const q1 = [cx + r * Math.cos(a1), cy + r * Math.sin(a1)];
    const q0 = [cx + r * Math.cos(acc), cy + r * Math.sin(acc)];
    s += `<path d="M ${p0[0].toFixed(1)} ${p0[1].toFixed(1)} A ${R} ${R} 0 ${large} 1 ${p1[0].toFixed(1)} ${p1[1].toFixed(1)} L ${q1[0].toFixed(1)} ${q1[1].toFixed(1)} A ${r} ${r} 0 ${large} 0 ${q0[0].toFixed(1)} ${q0[1].toFixed(1)} Z" fill="${g.color}" opacity="0.95"/>`;
    acc = a1;
  }
  s += `<text x="${cx}" y="${cy - 4}" text-anchor="middle" style="${labelStyle(24, 800, C.text)}">${counts.included}</text>
<text x="${cx}" y="${cy + 16}" text-anchor="middle" style="${labelStyle(10, 600, C.faint)}">included</text>`;
  const lx = 300;
  segs.forEach((g, i) => {
    const y = 58 + i * 34;
    s += `<rect x="${lx}" y="${y}" width="12" height="12" rx="3" fill="${g.color}"/>
<text x="${lx + 20}" y="${y + 10}" style="${labelStyle(12, 600, C.text)}">${g.label}</text>
<text x="${W - 24}" y="${y + 10}" text-anchor="end" style="${labelStyle(12, 700, C.slate)}">${g.v}</text>`;
  });
  return wrap(s, W, H, "AI screening outcome", `${total} papers screened`);
}

/* -------------------------------------------------------------------------- */
/*  4. citations scatter / top papers                                          */
/* -------------------------------------------------------------------------- */

export function chartTopPapers(papers: VizPaper[]): string {
  const rows = papers
    .filter((p) => (p.citationCount ?? 0) > 0)
    .sort((a, b) => (b.citationCount ?? 0) - (a.citationCount ?? 0))
    .slice(0, 8);
  if (rows.length === 0) return "";
  const max = Math.max(1, ...rows.map((p) => p.citationCount ?? 0));

  const W = 720;
  const H = 60 + rows.length * 40 + 20;
  const L = 210;
  const barMax = W - L - 90;
  let s = `<text x="24" y="22" style="${labelStyle(13, 700, C.text)}">Most cited papers</text>`;
  rows.forEach((p, i) => {
    const y = 44 + i * 40;
    const wpx = Math.max(8, (barMax * (p.citationCount ?? 0)) / max);
    const short = p.title.length > 34 ? p.title.slice(0, 33) + "…" : p.title;
    s += `<text x="${L - 12}" y="${y + 22}" text-anchor="end" style="${labelStyle(11, 600, C.text)}">${esc(short)}</text>
<rect x="${L}" y="${y + 8}" width="${wpx.toFixed(0)}" height="18" rx="6" fill="${i === 0 ? C.amber : C.blue}" opacity="${i === 0 ? 1 : 0.85}"/>
<text x="${(L + wpx + 10).toFixed(0)}" y="${y + 22}" style="${labelStyle(11, 700, C.slate)}">${p.citationCount}</text>`;
  });
  return wrap(s, W, H, "Most cited papers", `top ${rows.length} by citations`);
}

/* -------------------------------------------------------------------------- */
/*  5. topic mind map                                                          */
/* -------------------------------------------------------------------------- */

export function vizMindMap(mm: MindMapData): string {
  const branches = (mm.branches ?? []).slice(0, 8);
  if (branches.length === 0) return "";

  const W = 720;
  const H = 420;
  const hub = { x: 360, y: H / 2 };
  const palette = [C.blue, C.teal, C.violet, C.amber, C.rose, C.slate, "#0891B2", "#65A30D"];

  let s = `<text x="24" y="24" style="${labelStyle(13, 700, C.text)}">Topic map</text>
<circle cx="${hub.x}" cy="${hub.y}" r="46" fill="${C.blueSoft}" stroke="${C.blue}" stroke-width="2"/>`;
  const hubLabel = mm.topic.length > 26 ? mm.topic.slice(0, 25) + "…" : mm.topic;
  const hubWords = hubLabel.split(" ");
  if (hubWords.length > 2) {
    s += `<text x="${hub.x}" y="${hub.y - 4}" text-anchor="middle" style="${labelStyle(10, 700, C.text)}">${esc(hubWords.slice(0, 2).join(" "))}</text>
<text x="${hub.x}" y="${hub.y + 10}" text-anchor="middle" style="${labelStyle(10, 700, C.text)}">${esc(hubWords.slice(2).join(" "))}</text>`;
  } else {
    s += `<text x="${hub.x}" y="${hub.y + 4}" text-anchor="middle" style="${labelStyle(10, 700, C.text)}">${esc(hubLabel)}</text>`;
  }

  branches.forEach((b, i) => {
    const ang = -Math.PI / 2 + (i * Math.PI * 2) / branches.length;
    const rad = 155;
    const bx = hub.x + rad * Math.cos(ang) * 1.35;
    const by = hub.y + rad * Math.sin(ang) * 0.82;
    const col = palette[i % palette.length];
    s += `<path d="M ${hub.x} ${hub.y} Q ${(hub.x + bx) / 2} ${(hub.y + by) / 2 - 26} ${bx.toFixed(0)} ${by.toFixed(0)}" fill="none" stroke="${col}" stroke-width="1.6" opacity="0.7"/>`;
    const lbl = b.label.length > 24 ? b.label.slice(0, 23) + "…" : b.label;
    s += `<rect x="${(bx - 74).toFixed(0)}" y="${(by - 22).toFixed(0)}" width="148" height="44" rx="12" fill="${C.paper}" stroke="${col}" stroke-width="1.8"/>`;
    const words = lbl.split(" ");
    if (words.length > 2) {
      s += `<text x="${bx.toFixed(0)}" y="${(by - 5).toFixed(0)}" text-anchor="middle" style="${labelStyle(10, 700, C.text)}">${esc(words.slice(0, 3).join(" "))}</text>
<text x="${bx.toFixed(0)}" y="${(by + 9).toFixed(0)}" text-anchor="middle" style="${labelStyle(10, 700, C.text)}">${esc(words.slice(3).join(" "))}</text>`;
    } else {
      s += `<text x="${bx.toFixed(0)}" y="${(by + 4).toFixed(0)}" text-anchor="middle" style="${labelStyle(10, 700, C.text)}">${esc(lbl)}</text>`;
    }
    if (b.count) {
      s += `<circle cx="${(bx + 62).toFixed(0)}" cy="${(by - 16).toFixed(0)}" r="10" fill="${col}"/>
<text x="${(bx + 62).toFixed(0)}" y="${(by - 12.5).toFixed(0)}" text-anchor="middle" style="${labelStyle(9, 800, '#fff')}">${b.count}</text>`;
    }
    (b.children ?? []).slice(0, 2).forEach((c, j) => {
      const chx = bx + (i % 2 === 0 ? -150 : 150) * (j === 0 ? 1 : 0.94);
      const chy = by + (j === 0 ? -34 : 34);
      const cl = c.label.length > 22 ? c.label.slice(0, 21) + "…" : c.label;
      s += `<line x1="${bx.toFixed(0)}" y1="${by.toFixed(0)}" x2="${chx.toFixed(0)}" y2="${chy.toFixed(0)}" stroke="${col}" stroke-width="1" opacity="0.45" stroke-dasharray="3 3"/>`;
      s += `<rect x="${(chx - 70).toFixed(0)}" y="${(chy - 14).toFixed(0)}" width="140" height="26" rx="8" fill="#F8FAFC" stroke="${C.line}"/>`;
      s += `<text x="${chx.toFixed(0)}" y="${(chy + 4).toFixed(0)}" text-anchor="middle" style="${labelStyle(9, 500, C.slate)}">${esc(cl)}</text>`;
    });
  });
  return wrap(s, W, H, "Topic mind map", mm.topic);
}

/* -------------------------------------------------------------------------- */
/*  6. numeric comparison chart (first numeric column, grouped bars)          */
/* -------------------------------------------------------------------------- */

const NUM_RE = /-?\d+(?:\.\d+)?/;

function firstNumber(v: string | undefined): number | null {
  if (!v) return null;
  const m = String(v).match(NUM_RE);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

export function chartCompareNumeric(compare: CompareTableData): string {
  /* find the column whose cells are mostly numeric and positive-ish */
  const numericCols = compare.columns
    .map((c) => ({
      col: c,
      values: compare.rows.map((r) => firstNumber(cellValue(r, c) === "—" ? "" : cellValue(r, c))),
    }))
    .filter((x) => x.values.filter((v) => v !== null).length >= Math.max(2, Math.ceil(compare.rows.length / 2)));
  if (numericCols.length === 0) return "";

  /* prefer a column named like a headline metric */
  const kw = /(sample|n\b|patients|size|effect|age|citations|dose|r2|score)/i;
  const chosen =
    numericCols.find((x) => kw.test(x.col.name)) ?? numericCols[0];

  const rows = compare.rows
    .map((r) => ({
      label: r.paper.title.length > 28 ? r.paper.title.slice(0, 27) + "…" : r.paper.title,
      v: firstNumber(cellValue(r, chosen.col) === "—" ? "" : cellValue(r, chosen.col)),
    }))
    .filter((x): x is { label: string; v: number } => x.v !== null)
    .slice(0, 10);
  if (rows.length === 0) return "";

  const vals = rows.map((r) => r.v);
  const min = Math.min(0, ...vals);
  const max = Math.max(1, ...vals);
  const negatives = vals.some((v) => v < 0);
  const zeroY = negatives ? null : null;

  const W = 720;
  const H = 70 + rows.length * 38 + 16;
  const L = 230;
  const Rm = 70;
  const T = 34;
  const plotW = W - L - Rm;
  const barH = 20;
  const n = rows.length;
  const plotH = n * 38;
  const y0 = T + plotH; // baseline (zero line when all positive)
  const scale = (v: number) => ((v - min) / (max - min || 1)) * plotW;

  let s = `<text x="24" y="22" style="${labelStyle(13, 700, C.text)}">${esc(chosen.col.name)} by study</text>`;
  rows.forEach((r, i) => {
    const y = T + i * 38;
    const wpx = Math.max(6, scale(r.v) - scale(min));
    const x = L;
    s += `<text x="${L - 12}" y="${y + 24}" text-anchor="end" style="${labelStyle(11, 600, C.text)}">${esc(r.label)}</text>`;
    s += `<rect x="${x}" y="${y + 6}" width="${wpx.toFixed(1)}" height="${barH}" rx="6" fill="${C.teal}" opacity="${0.92 - i * 0.05}"/>`;
    s += `<text x="${(x + wpx + 10).toFixed(1)}" y="${y + 21}" style="${labelStyle(11, 700, C.teal)}">${r.v}</text>`;
    void zeroY;
  });
  s += `<line x1="${L}" y1="${T - 6}" x2="${L}" y2="${y0 + 6}" stroke="${C.slate}" stroke-width="1.2"/>`;
  return wrap(s, W, H, `${chosen.col.name} by study`, `${rows.length} studies · from the comparison table`);
}

/* -------------------------------------------------------------------------- */
/*  7. aggregate suite for a dataset                                           */
/* -------------------------------------------------------------------------- */

export type VizSuiteInput = {
  papers: VizPaper[];
  screening: ScreenCounts | null;
  compare: CompareTableData | null;
  mindmap: MindMapData | null;
};

/** Build all applicable figures; returns { svgs: string[], html } skipping empties. */
export function buildVizSuite(input: VizSuiteInput): { svgs: string[]; html: string } {
  const svgs = [
    chartPapersByYear(input.papers),
    chartSources(input.papers),
    input.screening ? chartScreening(input.screening) : "",
    chartTopPapers(input.papers),
    input.compare ? chartCompareNumeric(input.compare) : "",
    input.mindmap ? vizMindMap(input.mindmap) : "",
  ].filter(Boolean);
  return { svgs, html: svgs.join("\n") };
}
