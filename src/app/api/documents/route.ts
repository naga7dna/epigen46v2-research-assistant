import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

function words(content: string): number {
  return content.replace(/<[^>]*>/g, " ").split(/\s+/).filter(Boolean).length;
}

function preview(content: string): string {
  return content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

/** GET: list the signed-in user's documents */
export async function GET(req: NextRequest) {
  try {
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const docs = await db.document.findMany({
      where: { projectId: project.id },
      orderBy: { updatedAt: "desc" },
    });
    return NextResponse.json({
      documents: docs.map((d) => ({
        id: d.id,
        title: d.title,
        kind: d.kind,
        content: d.content,
        words: words(d.content),
        preview: preview(d.content),
        createdAt: d.createdAt.toISOString(),
        updatedAt: d.updatedAt.toISOString(),
      })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Documents fetch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** POST: create a new document */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      title?: string;
      content?: string;
      kind?: string;
    };
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const doc = await db.document.create({
      data: {
        projectId: project.id,
        title: (body.title ?? "Untitled document").slice(0, 200),
        content: body.content ?? "",
        kind: body.kind ?? "doc",
      },
    });
    return NextResponse.json({
      document: {
        id: doc.id,
        title: doc.title,
        kind: doc.kind,
        content: doc.content,
        words: words(doc.content),
        preview: preview(doc.content),
        createdAt: doc.createdAt.toISOString(),
        updatedAt: doc.updatedAt.toISOString(),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Create failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
