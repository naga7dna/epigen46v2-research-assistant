import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, keyFingerprint, maskKey } from "@/lib/auth";
import { invalidateGroqCache, validateGroqKey } from "@/lib/ai";

export const maxDuration = 60;

async function requireAdmin(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user || !user.isAdmin) return null;
  return user;
}

function shape(k: {
  id: string;
  provider: string;
  label: string | null;
  isActive: boolean;
  keyValue: string;
  createdAt: Date;
  addedById: string | null;
  addedBy?: { username: string } | null;
}) {
  return {
    id: k.id,
    provider: k.provider,
    label: k.label,
    masked: maskKey(k.keyValue),
    fingerprint: keyFingerprint(k.keyValue),
    isActive: k.isActive,
    createdAt: k.createdAt,
    addedById: k.addedById,
    owner: k.addedBy?.username ?? (k.addedById ? "?" : "system"),
  };
}

/* GET: all keys */
export async function GET(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  const keys = await db.aIKey.findMany({
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    include: { addedBy: { select: { username: true } } },
  });
  return NextResponse.json({ keys: keys.map(shape) });
}

/* POST: add a key (validated against Groq when possible) */
export async function POST(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (!admin) return NextResponse.json({ error: "Admin only" }, { status: 403 });

  try {
    const body = (await req.json()) as {
      key?: string;
      label?: string;
      /* validation performed in the admin's BROWSER (server IP is blocked by
         Groq's CDN, so server-side checks always fail here) */
      clientValidation?: { outcome?: "valid" | "invalid" | "unreachable"; modelCount?: number; reason?: string };
    };
    const key = (body.key ?? "").trim();
    const label = (body.label ?? "").trim() || "Admin key";
    if (!key.startsWith("gsk_")) {
      return NextResponse.json(
        { error: "Groq keys start with gsk_." },
        { status: 400 }
      );
    }

    const all = await db.aIKey.findMany({ where: { provider: "groq" } });
    if (all.some((k) => keyFingerprint(k.keyValue) === keyFingerprint(key))) {
      return NextResponse.json({ error: "Key already registered" }, { status: 409 });
    }

    /* browser validation wins; server-side check only as a fallback */
    let valid: boolean;
    let reason: string | undefined;
    let modelCount = 0;
    if (body.clientValidation?.outcome) {
      if (body.clientValidation.outcome === "valid") {
        valid = true;
        modelCount = body.clientValidation.modelCount ?? 0;
      } else if (body.clientValidation.outcome === "invalid") {
        valid = false;
        reason = body.clientValidation.reason ?? "Groq rejected the key";
      } else {
        valid = true;
        reason = "could not verify from your network — added anyway";
      }
    } else {
      const check = await validateGroqKey(key);
      valid = check.valid;
      reason = check.reason;
      modelCount = check.models?.length ?? 0;
    }
    const created = await db.aIKey.create({
      data: {
        provider: "groq",
        keyValue: key,
        label,
        isActive: valid,
        addedById: admin.id,
      },
      include: { addedBy: { select: { username: true } } },
    });
    invalidateGroqCache();
    return NextResponse.json({
      key: shape(created),
      validation: valid
        ? { valid: true, modelCount }
        : { valid: false, reason: reason ?? "rejected" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to add key";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/* PATCH: toggle active / rename */
export async function PATCH(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  try {
    const body = (await req.json()) as { id?: string; isActive?: boolean; label?: string };
    if (!body.id) return NextResponse.json({ error: "id required" }, { status: 400 });
    const data: { isActive?: boolean; label?: string } = {};
    if (typeof body.isActive === "boolean") data.isActive = body.isActive;
    if (typeof body.label === "string" && body.label.trim()) data.label = body.label.trim();
    const updated = await db.aIKey.update({
      where: { id: body.id },
      data,
      include: { addedBy: { select: { username: true } } },
    });
    invalidateGroqCache();
    return NextResponse.json({ key: shape(updated) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to update key";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/* DELETE: remove a key */
export async function DELETE(req: NextRequest) {
  if (!(await requireAdmin(req))) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }
  try {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const key = await db.aIKey.findUnique({ where: { id } });
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });

    /* never allow deleting the last active key — keeps Groq path alive */
    if (key.isActive) {
      const activeCount = await db.aIKey.count({ where: { provider: "groq", isActive: true } });
      if (activeCount <= 1) {
        return NextResponse.json(
          { error: "Can't delete the only active key — add another first." },
          { status: 400 }
        );
      }
    }
    await db.aIKey.delete({ where: { id } });
    invalidateGroqCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to delete key";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
