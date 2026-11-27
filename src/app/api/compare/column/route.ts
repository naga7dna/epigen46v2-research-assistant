import { NextRequest, NextResponse } from "next/server";
import { chatJSON, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";

export const maxDuration = 120;

/**
 * POST /api/compare/column
 * Fills values for one column across all table rows — used when the user
 * adds a new column or renames an existing one and wants AI to refill it.
 *
 * body: {
 *   prompt:        original comparison prompt (context)
 *   column:        { name, description? }        — the column to fill
 *   rows:          [{ title, authors?, year?, abstract? }]  — papers in the table
 *   existingColumns?: string[]  — current column names (extra context)
 * }
 * -> { values: [{ title, value }] }
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      prompt?: string;
      column?: { name?: string; description?: string };
      rows?: { title?: string; authors?: string; year?: number; abstract?: string }[];
      existingColumns?: string[];
    };

    const prompt = (body.prompt ?? "").trim();
    const columnName = (body.column?.name ?? "").trim();
    const rows = (body.rows ?? []).filter((r) => r.title);

    if (!prompt || !columnName || rows.length === 0) {
      return NextResponse.json(
        { error: "prompt, column.name and rows are required" },
        { status: 400 }
      );
    }
    const sessionUser = await maybeUser(req);
    const callOpts = {
      userId: sessionUser?.id,
      action: "compare-column",
      detail: `${columnName} (${prompt.slice(0, 60)})`,
      preferredModel: sessionUser?.preferredModel,
      bodyFlags: body,
    };

    const system = `You are filling in one column of an Elicit-style paper-comparison table.

The user is comparing papers for the research prompt: "${prompt}".
Column to fill: "${columnName}"${body.column?.description ? ` — ${body.column.description}` : ""}.
${body.existingColumns?.length ? `Other columns already in the table (context only): ${body.existingColumns.join(", ")}. Even if this column overlaps with one of them, STILL fill it with the most accurate, specific value you can — never refuse or leave it blank.` : ""}

For EACH paper listed, produce the value of this column.
Rules:
- In the output, echo each paper's "title" EXACTLY as listed below, unchanged (no year, no edits).
- CRITICAL: Any abstract provided is OPTIONAL background only — it usually does NOT contain the answer. Answer from your own knowledge of these published papers/trials/studies. NEVER write "Not reported" merely because the abstract is silent on the value.
- Values must be specific and information-dense: numbers with units, percentages, HR/RR with CI, doses, counts (e.g. "4,744 patients", "HR 0.74 (95% CI 0.65-0.85)", "10 mg daily").
- Keep every value under 14 words.
- Only write "Not reported" when the information is truly unknowable even with domain expertise.

Return JSON exactly:
{ "values": [ { "title": "<exact same paper title>", "value": "<cell value>" } ] }`;

    const user = rows
      .map(
        (r) =>
          `- "${r.title}"${r.year ? ` (${r.year})` : ""}${r.authors ? ` by ${r.authors}` : ""}${r.abstract ? ` — ${r.abstract.replace(/\s+/g, " ").slice(0, 220)}` : ""}`
      )
      .join("\n");

    /* Attempt 1: with abstracts (richest context). GLM sometimes returns
       empty values when abstracts overload the prompt — if so, retry once
       without them and merge (non-empty values win). */
    const attempt1 = await chatJSON<{ values?: { title?: string; value?: string }[] }>(
      system,
      user,
      { ...callOpts, maxTokens: 1800 }
    );

    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/\((?:19|20)\d{2}\)/g, "")
        .replace(/[^a-z0-9]/g, "");

    const byNorm = new Map<string, string>();
    const collect = (vals?: { title?: string; value?: string }[]) => {
      if (!Array.isArray(vals)) return;
      for (const v of vals) {
        if (!v.title) continue;
        const key = norm(String(v.title));
        const val = String(v.value ?? "").trim();
        if (val || !byNorm.has(key)) byNorm.set(key, val);
      }
    };
    collect(attempt1?.data.values);

    const hasEmpty =
      !attempt1 ||
      !Array.isArray(attempt1.data.values) ||
      attempt1.data.values.length === 0 ||
      attempt1.data.values.every(
        (v) =>
          !String(v.value ?? "").trim() ||
          /^not reported$/i.test(String(v.value ?? "").trim())
      );

    let provider = attempt1?.provider;
    if (hasEmpty) {
      const leanUser = rows.map((r) => `- "${r.title}"${r.year ? ` (${r.year})` : ""}`).join("\n");
      const retry = await chatJSON<{ values?: { title?: string; value?: string }[] }>(
        system,
        leanUser,
        { ...callOpts, maxTokens: 1800 }
      );
      collect(retry?.data.values);
      if (retry) provider = retry.provider;
    }

    if (byNorm.size > 0) {
      const values = rows.map((r) => ({
        title: String(r.title),
        value: byNorm.get(norm(String(r.title))) || "Not reported",
      }));
      return NextResponse.json({ values, provider });
    }

    return NextResponse.json(
      { error: "AI could not fill the column", values: [] },
      { status: 502 }
    );
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Column fill failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
