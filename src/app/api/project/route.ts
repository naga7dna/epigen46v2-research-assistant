import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";
import type { Paper } from "@/lib/types";

/** GET: project stats + saved papers (scoped to the signed-in user) */
export async function GET(req: NextRequest) {
  try {
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const saved = await db.savedPaper.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
    });
    const notes = await db.note.count({ where: { projectId: project.id } });
    return NextResponse.json({
      project: {
        id: project.id,
        name: project.name,
        paperCount: saved.length,
        noteCount: notes,
      },
      savedPapers: saved.map(
        (p): Paper => ({
          id: p.id,
          title: p.title,
          authors: p.authors,
          year: p.year ?? 2022,
          citationCount: p.citationCount ?? 0,
          journal: p.journal ?? "",
          openAccess: p.openAccess,
          isNew: p.isNew,
          abstract: p.abstract ?? undefined,
          url: p.url ?? undefined,
          source: p.source ?? undefined,
          screenStatus: (p.screenStatus as Paper["screenStatus"]) ?? null,
          screenNote: p.screenNote ?? undefined,
        })
      ),
      notesCount: notes,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Project fetch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** POST: save a paper to the user's project */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Partial<Paper> & { source?: string };
    if (!body.title) {
      return NextResponse.json({ error: "title required" }, { status: 400 });
    }
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const saved = await db.savedPaper.upsert({
      where: { projectId_title: { projectId: project.id, title: body.title } },
      update: {},
      create: {
        projectId: project.id,
        title: body.title,
        authors: body.authors ?? "Unknown",
        year: body.year ?? null,
        citationCount: body.citationCount ?? null,
        journal: body.journal ?? null,
        openAccess: body.openAccess ?? false,
        isNew: body.isNew ?? false,
        abstract: body.abstract ?? null,
        url: body.url ?? null,
        source: body.source ?? null,
      },
    });
    const count = await db.savedPaper.count({ where: { projectId: project.id } });
    return NextResponse.json({ ok: true, paperId: saved.id, paperCount: count });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Save failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** DELETE: remove a saved paper */
export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    await db.savedPaper.deleteMany({ where: { id, projectId: project.id } });
    const count = await db.savedPaper.count({ where: { projectId: project.id } });
    return NextResponse.json({ ok: true, paperCount: count });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Delete failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
