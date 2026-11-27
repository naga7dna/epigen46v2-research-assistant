import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

/** POST: add a note (e.g. AI analysis snapshot, brainstorm idea) to the user's project */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { title?: string; content?: string; kind?: string };
    if (!body.title || !body.content) {
      return NextResponse.json({ error: "title and content required" }, { status: 400 });
    }
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    await db.note.create({
      data: {
        projectId: project.id,
        title: body.title,
        content: body.content,
        kind: body.kind ?? "note",
      },
    });
    const notes = await db.note.count({ where: { projectId: project.id } });
    return NextResponse.json({ ok: true, noteCount: notes });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Note failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
