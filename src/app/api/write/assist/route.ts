import { NextRequest, NextResponse } from "next/server";
import { chatAI, handoffResponse } from "@/lib/ai";
import { maybeUser } from "@/lib/auth";

export const maxDuration = 120;

const MODES: Record<string, string> = {
  continue: "Continue writing from where the text stops. Match its tone and tense. 1-3 paragraphs.",
  improve: "Rewrite the selected text to be clearer, more precise and better structured. Keep the meaning and roughly the same length.",
  expand: "Expand the selected text with more detail, evidence and nuance. 2-3x the original length.",
  shorten: "Condense the selected text to its essentials. Keep every key claim. About half the length.",
  grammar: "Fix grammar, spelling and punctuation in the selected text. Change nothing else.",
  simplify: "Rewrite the selected text in plain, simple language a first-year student would understand.",
  academic: "Rewrite the selected text in formal academic register, precise and hedged appropriately.",
  summarize: "Summarize the selected text in 2-4 bullet points.",
  custom: "Follow the user's instruction exactly.",
};

/** POST { mode, instruction?, selection?, docTitle?, context? } → { html, thinking } */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      mode?: string;
      instruction?: string;
      selection?: string;
      docTitle?: string;
      context?: string;
    };
    const mode = body.mode && MODES[body.mode] ? body.mode : "custom";
    const selection = (body.selection ?? "").trim();
    const instruction = (body.instruction ?? "").trim();

    if (!selection && (mode !== "continue" || !body.context?.trim())) {
      return NextResponse.json(
        { error: "Select some text in the document first (or provide document context)." },
        { status: 400 }
      );
    }
    const sessionUser = await maybeUser(req);

    const system = `You are the writing assistant inside a Google-Docs-style research editor. You edit text on request.

Rules:
- Return ONLY the replacement/insertion as clean HTML using <p>, <h2>, <h3>, <ul>, <ol>, <li>, <b>, <i>, <blockquote>. No <html>/<head>/<body> wrappers, no markdown, no commentary.
- If asked to continue, write a natural continuation (no repetition of the given text).
- Keep the author's voice; never add meta commentary like "Here is the improved text:".
- Academic, precise, no invented statistics or citations.`;

    const user = `Document title: ${body.docTitle || "Untitled"}
Document context (surrounding text): ${(body.context || "").slice(0, 3000)}

Task: ${MODES[mode]}${mode === "custom" && instruction ? `\nInstruction: ${instruction}` : ""}

${selection ? `Selected text to operate on:\n"""\n${selection.slice(0, 4000)}\n"""` : "(no selection — continue from the document context)"}`;

    const result = await chatAI(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        maxTokens: 2000,
        userId: sessionUser?.id,
        action: "write-assist",
        detail: `${mode}: ${body.docTitle ?? ""}`,
        preferredModel: sessionUser?.preferredModel,
        bodyFlags: body,
      }
    );

    let html = result?.text ?? "";
    html = html.replace(/```(?:html)?/g, "").trim();

    if (!html) {
      return NextResponse.json({ error: "The AI returned nothing — try again." }, { status: 502 });
    }

    return NextResponse.json({
      html,
      provider: result?.provider,
      model: result?.model,
      thinking: `Read the selection (${selection ? `${selection.split(/\s+/).length} words` : "end of document"}), applied "${mode}"${
        instruction ? ` with your instruction` : ""
      }, and wrote the result in the document's own voice.`,
    });
  } catch (e) {
    const handoff = handoffResponse(e);
    if (handoff) return handoff;
    const msg = e instanceof Error ? e.message : "Assist failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
