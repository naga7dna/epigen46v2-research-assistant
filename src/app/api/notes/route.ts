import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

/** GET: list the user's notes */
export async function GET(req: NextRequest) {
  try {
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const notes = await db.note.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    return NextResponse.json({
      notes: notes.map((n) => ({
        id: n.id,
        title: n.title,
        content: n.content,
        kind: n.kind,
        createdAt: n.createdAt.toISOString(),
      })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Notes fetch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** POST: create a note */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { title?: string; content?: string; kind?: string };
    if (!body.title?.trim()) {
      return NextResponse.json({ error: "title required" }, { status: 400 });
    }
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const note = await db.note.create({
      data: {
        projectId: project.id,
        title: body.title.trim().slice(0, 200),
        content: body.content ?? "",
        kind: body.kind ?? "note",
      },
    });
    return NextResponse.json({
      note: {
        id: note.id,
        title: note.title,
        content: note.content,
        kind: note.kind,
        createdAt: note.createdAt.toISOString(),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Create failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** PUT: update a note { id, title?, content? } */
export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { id?: string; title?: string; content?: string };
    if (!body.id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const data: { title?: string; content?: string } = {};
    if (typeof body.title === "string" && body.title.trim())
      data.title = body.title.trim().slice(0, 200);
    if (typeof body.content === "string") data.content = body.content;
    const res = await db.note.updateMany({ where: { id: body.id, projectId: project.id }, data });
    if (res.count === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Update failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** DELETE a note by ?id= */
export async function DELETE(req: NextRequest) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    await db.note.deleteMany({ where: { id, projectId: project.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Delete failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
