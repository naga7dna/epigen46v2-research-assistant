import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

/** GET: list the user's research-agent runs */
export async function GET(req: NextRequest) {
  try {
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const runs = await db.agentRun.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return NextResponse.json({
      runs: runs.map((r) => ({
        id: r.id,
        goal: r.goal,
        status: r.status,
        documentId: r.documentId,
        createdAt: r.createdAt.toISOString(),
        stepCount: (() => {
          try {
            return (JSON.parse(r.log) as unknown[]).length;
          } catch {
            return 0;
          }
        })(),
      })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Agent runs fetch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** POST: create or update an agent run */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      id?: string;
      goal: string;
      status?: string;
      log?: unknown[];
      documentId?: string | null;
    };
    if (!body.goal) return NextResponse.json({ error: "goal required" }, { status: 400 });
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const log = JSON.stringify(body.log ?? []);
    const run = body.id
      ? await db.agentRun.updateMany({
          where: { id: body.id, projectId: project.id },
          data: {
            goal: body.goal,
            status: body.status ?? "running",
            log,
            ...(body.documentId !== undefined ? { documentId: body.documentId } : {}),
          },
        })
      : null;
    if (run && run.count === 0)
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    const saved = body.id
      ? await db.agentRun.findUnique({ where: { id: body.id } })
      : await db.agentRun.create({
          data: {
            projectId: project.id,
            goal: body.goal,
            status: body.status ?? "running",
            log,
            documentId: body.documentId ?? null,
          },
        });
    return NextResponse.json({
      run: {
        id: saved!.id,
        goal: saved!.goal,
        status: saved!.status,
        documentId: saved!.documentId,
        createdAt: saved!.createdAt.toISOString(),
        stepCount: (() => {
          try {
            return (JSON.parse(saved!.log) as unknown[]).length;
          } catch {
            return 0;
          }
        })(),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Agent run save failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** DELETE an agent run by ?id= */
export async function DELETE(req: NextRequest) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    await db.agentRun.deleteMany({ where: { id, projectId: project.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Delete failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
