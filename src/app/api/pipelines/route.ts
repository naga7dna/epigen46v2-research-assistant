import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getOrCreateUserProject, maybeUser } from "@/lib/auth";

/** GET: list the user's pipelines, or a single full pipeline via ?id= */
export async function GET(req: NextRequest) {
  try {
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const id = new URL(req.url).searchParams.get("id");
    if (id) {
      const pipe = await db.pipeline.findFirst({ where: { id, projectId: project.id } });
      if (!pipe) return NextResponse.json({ error: "Not found" }, { status: 404 });
      return NextResponse.json({
        pipeline: { id: pipe.id, name: pipe.name, graph: pipe.graph },
      });
    }
    const pipes = await db.pipeline.findMany({
      where: { projectId: project.id },
      orderBy: { updatedAt: "desc" },
    });
    return NextResponse.json({
      pipelines: pipes.map((p) => ({
        id: p.id,
        name: p.name,
        nodeCount: (() => {
          try {
            return (JSON.parse(p.graph).nodes ?? []).length;
          } catch {
            return 0;
          }
        })(),
        updatedAt: p.updatedAt.toISOString(),
      })),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Pipelines fetch failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** POST: create a pipeline { name, graph } */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { name?: string; graph?: object | string };
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const graph =
      typeof body.graph === "string" ? body.graph : JSON.stringify(body.graph ?? { nodes: [], edges: [] });
    const pipe = await db.pipeline.create({
      data: {
        projectId: project.id,
        name: (body.name ?? "Untitled pipeline").slice(0, 120),
        graph,
      },
    });
    return NextResponse.json({ pipeline: { id: pipe.id, name: pipe.name, graph: pipe.graph } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Create failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** PUT: update a pipeline { id, name?, graph? } */
export async function PUT(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      id?: string;
      name?: string;
      graph?: object | string;
    };
    if (!body.id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    const data: { name?: string; graph?: string } = {};
    if (typeof body.name === "string" && body.name.trim())
      data.name = body.name.trim().slice(0, 120);
    if (body.graph !== undefined)
      data.graph = typeof body.graph === "string" ? body.graph : JSON.stringify(body.graph);
    const res = await db.pipeline.updateMany({
      where: { id: body.id, projectId: project.id },
      data,
    });
    if (res.count === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const pipe = await db.pipeline.findUnique({ where: { id: body.id } });
    return NextResponse.json({ pipeline: { id: pipe!.id, name: pipe!.name, graph: pipe!.graph } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Update failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/** DELETE a pipeline by ?id= */
export async function DELETE(req: NextRequest) {
  try {
    const id = new URL(req.url).searchParams.get("id");
    if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const user = await maybeUser(req);
    const project = await getOrCreateUserProject(user);
    await db.pipeline.deleteMany({ where: { id, projectId: project.id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Delete failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
