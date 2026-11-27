import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";
import { invalidateGroqCache, validateGroqKey } from "@/lib/ai";

export const maxDuration = 60;

async function requireAdmin(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user || !user.isAdmin) return null;
  return user;
}

/* GET: all configured models */
export async function GET(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  const models = await db.modelConfig.findMany({
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return NextResponse.json({
    models: models.map((m) => ({
      id: m.id,
      modelId: m.modelId,
      name: m.name,
      provider: m.provider,
      enabled: m.enabled,
      sortOrder: m.sortOrder,
    })),
  });
}

/* POST: add a model (validated against Groq when a valid key exists) */
export async function POST(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  try {
    const body = (await req.json()) as { modelId?: string; name?: string };
    const modelId = (body.modelId ?? "").trim();
    const name = (body.name ?? "").trim() || modelId;
    if (!modelId) return NextResponse.json({ error: "modelId required" }, { status: 400 });

    const exists = await db.modelConfig.findUnique({ where: { modelId } });
    if (exists) return NextResponse.json({ error: "Model already exists" }, { status: 409 });

    /* check the model id is real: validate against any active key */
    let knownModel = false;
    let availableCount = 0;
    const keys = await db.aIKey.findMany({ where: { provider: "groq", isActive: true } });
    for (const k of keys) {
      const check = await validateGroqKey(k.keyValue);
      if (check.valid && check.models) {
        availableCount = check.models.length;
        knownModel = check.models.includes(modelId);
        break;
      }
    }

    const maxOrder = await db.modelConfig.aggregate({ _max: { sortOrder: true } });
    const created = await db.modelConfig.create({
      data: {
        provider: "groq",
        modelId,
        name,
        enabled: true,
        sortOrder: (maxOrder._max.sortOrder ?? 0) + 1,
      },
    });
    invalidateGroqCache();
    return NextResponse.json({
      model: {
        id: created.id,
        modelId: created.modelId,
        name: created.name,
        provider: created.provider,
        enabled: created.enabled,
        sortOrder: created.sortOrder,
      },
      validation: { knownModel, availableCount },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to add model";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/* PATCH: toggle enabled / rename / reorder */
export async function PATCH(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  try {
    const body = (await req.json()) as {
      id?: string;
      enabled?: boolean;
      name?: string;
      sortOrder?: number;
    };
    if (!body.id) return NextResponse.json({ error: "id required" }, { status: 400 });

    if (typeof body.enabled === "boolean" && body.enabled === false) {
      /* keep at least one model enabled */
      const model = await db.modelConfig.findUnique({ where: { id: body.id } });
      if (model?.enabled) {
        const enabledCount = await db.modelConfig.count({ where: { enabled: true } });
        if (enabledCount <= 1) {
          return NextResponse.json(
            { error: "At least one model must stay enabled." },
            { status: 400 }
          );
        }
      }
    }

    const data: { enabled?: boolean; name?: string; sortOrder?: number } = {};
    if (typeof body.enabled === "boolean") data.enabled = body.enabled;
    if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
    if (typeof body.sortOrder === "number") data.sortOrder = body.sortOrder;

    const updated = await db.modelConfig.update({ where: { id: body.id }, data });
    invalidateGroqCache();
    return NextResponse.json({
      model: {
        id: updated.id,
        modelId: updated.modelId,
        name: updated.name,
        provider: updated.provider,
        enabled: updated.enabled,
        sortOrder: updated.sortOrder,
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to update model";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/* DELETE: remove a model */
export async function DELETE(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  try {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const model = await db.modelConfig.findUnique({ where: { id } });
    if (!model) return NextResponse.json({ error: "Model not found" }, { status: 404 });

    const enabledCount = await db.modelConfig.count({ where: { enabled: true } });
    if (model.enabled && enabledCount <= 1) {
      return NextResponse.json(
        { error: "At least one enabled model must remain." },
        { status: 400 }
      );
    }

    /* clear preferences pointing at the removed model */
    await db.user.updateMany({
      where: { preferredModel: model.modelId },
      data: { preferredModel: null },
    });

    await db.modelConfig.delete({ where: { id } });
    invalidateGroqCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to delete model";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
