import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

function words(content: string): number {
  return content.replace(/<[^>]*>/g, " ").split(/\s+/).filter(Boolean).length;
}

function preview(content: string): string {
  return content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

function serialize(d: {
  id: string;
  title: string;
  kind: string;
  content: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: d.id,
    title: d.title,
    kind: d.kind,
    content: d.content,
    words: words(d.content),
    preview: preview(d.content),
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  };
}

/** GET a single document */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const doc = await db.document.findFirst({ where: { id, projectId: project.id } });
    if (!doc) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ document: serialize(doc) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Fetch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** PUT: save content / rename (autosave) */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = (await req.json()) as { title?: string; content?: string };
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const data: { title?: string; content?: string } = {};
    if (typeof body.title === "string" && body.title.trim())
      data.title = body.title.trim().slice(0, 200);
    if (typeof body.content === "string") data.content = body.content;
    const doc = await db.document.updateMany({
      where: { id, projectId: project.id },
      data,
    });
    if (doc.count === 0)
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    const updated = await db.document.findUnique({ where: { id } });
    return NextResponse.json({ document: serialize(updated!) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Save failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** DELETE a document */
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    await db.document.deleteMany({ where: { id, projectId: project.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Delete failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
