"use client";

import type { MindMapData, MindMapNode } from "@/lib/types";

/* shared helpers for the Topic Map visualizations */

export type ClusterInfo = {
  id: string;
  label: string;
  count: string;
  countNum: number;
  matchPct: number;
  relation?: string;
  color: string;
  tags: string[];
  children: MindMapNode[];
};

export const CLUSTER_PALETTE = [
  "#0D9488", // teal
  "#2563EB", // blue
  "#D97706", // amber
  "#7C3AED", // violet
  "#E11D48", // rose
  "#0284C7", // sky
];

export function parseCount(c?: string): number {
  if (!c) return 8000;
  const m = c.trim().toUpperCase().match(/^([\d.]+)\s*([KM]?)/);
  if (!m) return 8000;
  const n = parseFloat(m[1]);
  if (Number.isNaN(n)) return 8000;
  if (m[2] === "M") return Math.round(n * 1_000_000);
  if (m[2] === "K") return Math.round(n * 1_000);
  return Math.round(n);
}

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = (h << 5) - h + str.charCodeAt(i);
    h |= 0;
  }
  return Math.abs(h);
}

/** deterministic 88–99% relevance for a cluster label (like the reference map) */
export function matchPercent(label: string): number {
  return 88 + (hashString(label) % 12);
}

/** derive display clusters (categories) from the radial map branches */
export function deriveClusters(data: MindMapData): ClusterInfo[] {
  return (data.branches ?? []).map((b, i) => {
    const children = b.children ?? [];
    const tags: string[] = [];
    for (const c of children) {
      tags.push(c.label);
      for (const g of c.children ?? []) {
        if (tags.length < 10) tags.push(g.label);
      }
    }
    return {
      id: `cluster-${i}`,
      label: b.label,
      count: b.count ?? "8.0K",
      countNum: parseCount(b.count),
      matchPct: matchPercent(b.label),
      relation: b.relation,
      color: CLUSTER_PALETTE[i % CLUSTER_PALETTE.length],
      tags: tags.slice(0, 10),
      children,
    };
  });
}

export function countConcepts(data: MindMapData): number {
  let n = 0;
  for (const b of data.branches ?? []) {
    for (const c of b.children ?? []) {
      n += 1 + (c.children ?? []).length;
    }
  }
  return n;
}

/** wrap a label into balanced lines for SVG text */
export function wrapLabel(label: string, maxChars: number, maxLines: number): string[] {
  const words = label.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxChars) {
      if (current) lines.push(current.trim());
      current = w;
    } else {
      current = `${current} ${w}`.trim();
    }
  }
  if (current) lines.push(current.trim());
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].slice(0, maxChars - 1) + "…";
    return kept;
  }
  return lines;
}

/** shared pan/zoom props factory for the SVG canvases */
export function hexWithAlpha(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}
