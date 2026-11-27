import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser, SESSION_COOKIE } from "@/lib/auth";
import { cookies } from "next/headers";

export const maxDuration = 30;

/* active-project cookie — separate from the session so switching never logs out */
const PROJECT_COOKIE = "epigen_project";

async function activeProjectId(): Promise<string | null> {
  try {
    return (await cookies()).get(PROJECT_COOKIE)?.value ?? null;
  } catch {
    return null;
  }
}

function userProjectIds(userId: string): Promise<string[]> {
  return db.project
    .findMany({ where: { ownerUserId: userId }, select: { id: true } })
    .then((rows) => rows.map((r) => r.id));
}

/** GET → the user's projects + which one is active */
export async function GET(req: NextRequest) {
  try {
    const user = await maybeUser(req);
    if (!user) {
      return NextResponse.json({ error: "Sign in to manage projects" }, { status: 401 });
    }
    await getOrCreateUserProject(user);
    const projects = await db.project.findMany({
      where: { ownerUserId: user.id },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        name: true,
        updatedAt: true,
        papers: { select: { id: true } },
        notes: { select: { id: true } },
      },
    });
    const active = await activeProjectId();
    const ids = new Set(projects.map((p) => p.id));
    const activeId = active && ids.has(active) ? active : projects[0]?.id ?? null;
    return NextResponse.json({
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        paperCount: p.papers.length,
        noteCount: p.notes.length,
        updatedAt: p.updatedAt.toISOString(),
      })),
      activeId,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Projects fetch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** POST { name } → create a project and make it active */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { name?: string };
    const user = await maybeUser(req);
    if (!user) {
      return NextResponse.json({ error: "Sign in to manage projects" }, { status: 401 });
    }
    const name = (body.name ?? "").trim().slice(0, 80);
    if (!name) return NextResponse.json({ error: "Project name is required" }, { status: 400 });
    const project = await db.project.create({ data: { name, ownerUserId: user.id } });
    const res = NextResponse.json({
      project: { id: project.id, name: project.name },
      activeId: project.id,
    });
    res.cookies.set(PROJECT_COOKIE, project.id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Create failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** PUT { id } → switch the active project (also clears the session-scoped pick) */
export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as { id?: string };
    const user = await maybeUser(req);
    if (!user) {
      return NextResponse.json({ error: "Sign in to manage projects" }, { status: 401 });
    }
    const id = body.id ?? "";
    const owns = await userProjectIds(user.id);
    if (!owns.includes(id)) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const res = NextResponse.json({ ok: true, activeId: id });
    res.cookies.set(PROJECT_COOKIE, id, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Switch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** DELETE ?id= → delete one of MY projects (never the last one) */
export async function DELETE(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id") ?? "";
    const user = await maybeUser(req);
    if (!user) {
      return NextResponse.json({ error: "Sign in to manage projects" }, { status: 401 });
    }
    const owns = await userProjectIds(user.id);
    if (!owns.includes(id)) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    if (owns.length <= 1) {
      return NextResponse.json(
        { error: "This is your only project — create another before deleting it" },
        { status: 400 }
      );
    }
    await db.project.delete({ where: { id } });
    const nextActive = owns.find((x) => x !== id) ?? null;
    const res = NextResponse.json({ ok: true, activeId: nextActive });
    if (nextActive) {
      res.cookies.set(PROJECT_COOKIE, nextActive, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
      });
    }
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Delete failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
