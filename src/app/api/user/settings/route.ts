import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { GLM_MODEL_ID } from "@/lib/ai";

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json({ preferredModel: user.preferredModel });
}

export async function PUT(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  try {
    const body = (await req.json()) as { preferredModel?: string | null };
    let preferredModel: string | null = body.preferredModel ?? null;
    if (preferredModel === "auto" || preferredModel === "") preferredModel = null;

    /* allowed: the always-available built-in GLM model, or an enabled Groq model */
    if (preferredModel && preferredModel !== GLM_MODEL_ID) {
      const model = await db.modelConfig.findUnique({ where: { modelId: preferredModel } });
      if (!model || !model.enabled) {
        return NextResponse.json({ error: "Unknown or disabled model" }, { status: 400 });
      }
    }

    const updated = await db.user.update({
      where: { id: user.id },
      data: { preferredModel },
    });
    return NextResponse.json({ preferredModel: updated.preferredModel });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to save settings";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
