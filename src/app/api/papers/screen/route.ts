import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

/** POST: update a saved paper's screening status (Review stage) */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      paperId?: string;
      screenStatus?: "included" | "excluded" | "maybe" | null;
      screenNote?: string | null;
    };
    if (!body.paperId) {
      return NextResponse.json({ error: "paperId required" }, { status: 400 });
    }
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    await db.savedPaper.updateMany({
      where: { id: body.paperId, projectId: project.id },
      data: {
        screenStatus: body.screenStatus ?? null,
        ...(body.screenNote !== undefined ? { screenNote: body.screenNote } : {}),
      },
    });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Screening update failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
