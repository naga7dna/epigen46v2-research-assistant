import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";

export const maxDuration = 120;

/**
 * POST /api/compare/paper
 * Adds one new paper row to an existing comparison table — AI finds a paper
 * not yet in the table and fills every column for it.
 *
 * body: {
 *   prompt:         original comparison prompt
 *   columns:        [{ name, description? }]   — current table columns
 *   existingTitles: string[]                    — papers already in the table
 * }
 * -> { paper: { title, authors, year, journal, citations, source, abstract },
 *      cells: { "<column name>": "<value>" } }
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prompt?: string;
      columns?: { name?: string; description?: string }[];
      existingTitles?: string[];
    };

    const prompt = (body.prompt ?? "").trim();
    const columns = (body.columns ?? []).filter((c) => c.name);
    const existing = (body.existingTitles ?? []).filter(Boolean);

    if (!prompt || columns.length === 0) {
      return NextResponse.json({ error: "prompt and columns are required" }, { status: 400 });
    }
    const sessionUser = await maybeUser(req);
    const callOpts = {
      userId: sessionUser?.id,
      action: "compare-paper",
      detail: prompt.slice(0, 80),
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    };

    const system = `You are adding one more paper to an Elicit-style paper-comparison table.

Research prompt: "${prompt}".
Papers already in the table (do NOT repeat any of them): ${existing.length ? existing.map((t) => `"${t}"`).join("; ") : "none yet"}.

Find ONE different, highly relevant real or realistic paper for this comparison and fill every column for it.
Rules:
- Prefer a well-known, landmark paper in the domain that is missing from the table.
- Include paper metadata: realistic authors, year, journal, citation count, and source database ("PubMed", "GEO", "arXiv", "bioRxiv", "medRxiv", "Semantic Scholar", "Europe PMC", or "OpenAlex").
- Cell values: short (under 14 words), specific, information-dense (numbers with units, HR/RR with CI, doses, counts). Never "N/A" unless truly unknown.

Return JSON exactly:
{
  "paper": { "title": "...", "authors": "Lastname F., et al.", "year": 2023, "journal": "...", "citations": 123, "source": "PubMed", "abstract": "1 sentence" },
  "cells": { "<exact column name>": "<value>", ... }
}`;

    const user = `Columns to fill: ${columns.map((c) => `"${c.name}"`).join(", ")}\n\nAdd the next most relevant paper now.`;

    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const existingNorms = existing.map((t) => norm(t));
    const isDuplicate = (title?: string) => {
      if (!title) return false;
      const n = norm(title);
      return existingNorms.some((e) => e === n || (e.length > 5 && n.includes(e)) || (n.length > 5 && e.includes(n)));
    };

    let result = await chatJSON<{
      paper?: {
        title?: string;
        authors?: string;
        year?: number | string;
        journal?: string;
        citations?: number | string;
        source?: string;
        abstract?: string;
      };
      cells?: Record<string, string>;
    }>(system, user, { ...callOpts, maxTokens: 1600 });

    /* if the AI repeated an existing paper, ask once more with an explicit nudge */
    if (isDuplicate(result?.data.paper?.title)) {
      const retrySystem = `${system}\n\nIMPORTANT: your previous suggestion "${result?.data.paper?.title}" is ALREADY in the table — it is not allowed. Choose a genuinely different paper (different trial, dataset, method, or study).`;
      const retry = await chatJSON<{
        paper?: {
          title?: string;
          authors?: string;
          year?: number | string;
          journal?: string;
          citations?: number | string;
          source?: string;
          abstract?: string;
        };
        cells?: Record<string, string>;
      }>(retrySystem, user, { ...callOpts, maxTokens: 1600 });
      if (retry && !isDuplicate(retry.data.paper?.title)) result = retry;
    }

    if (result && result.data.paper?.title && !isDuplicate(result.data.paper.title)) {
      return NextResponse.json({
        paper: {
          title: String(result.data.paper.title),
          authors: result.data.paper.authors ? String(result.data.paper.authors) : "Various authors",
          year: Number(result.data.paper.year) || 2022,
          journal: result.data.paper.journal ? String(result.data.paper.journal) : "",
          citationCount: Number(result.data.paper.citations) || 0,
          source: result.data.paper.source ? String(result.data.paper.source) : "Semantic Scholar",
          abstract: result.data.paper.abstract ? String(result.data.paper.abstract) : undefined,
        },
        cells: Object.fromEntries(
          Object.entries(result.data.cells ?? {}).map(([k, v]) => [k, String(v ?? "")])
        ),
        provider: result.provider,
      });
    }

    return NextResponse.json({ error: "AI could not find another paper" }, { status: 502 });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Add paper failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
