import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser, keyFingerprint, maskKey } from "@/lib/auth";
import { invalidateGroqCache, validateGroqKey } from "@/lib/ai";

export const maxDuration = 60;

/* GET: the signed-in user's own added Groq keys (masked) */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const keys = await db.aIKey.findMany({
    where: { addedById: user.id },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({
    keys: keys.map((k) => ({
      id: k.id,
      label: k.label,
      masked: maskKey(k.keyValue),
      fingerprint: keyFingerprint(k.keyValue),
      isActive: k.isActive,
      createdAt: k.createdAt,
    })),
  });
}

/* POST: add a personal Groq key (validated first; admin sees it too) */
export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  try {
    const body = (await req.json()) as {
      key?: string;
      label?: string;
      /* validation performed in the USER'S BROWSER (the server IP is blocked
         by Groq's CDN, so server-side checks always fail here) */
      clientValidation?: { outcome?: "valid" | "invalid" | "unreachable"; modelCount?: number; reason?: string };
    };
    const key = (body.key ?? "").trim();
    const label = (body.label ?? "").trim() || `${user.username}'s key`;
    if (!key.startsWith("gsk_")) {
      return NextResponse.json(
        { error: "That doesn't look like a Groq key (should start with gsk_)." },
        { status: 400 }
      );
    }

    /* duplicate check across ALL keys so users don't re-add the shared one */
    const allKeys = await db.aIKey.findMany({ where: { provider: "groq" } });
    if (allKeys.some((k) => keyFingerprint(k.keyValue) === keyFingerprint(key))) {
      return NextResponse.json(
        { error: "This key is already registered on this instance." },
        { status: 409 }
      );
    }

    /* validation: browser result wins (server can't reach Groq); fall back to
       a server-side attempt only when the browser didn't check */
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
        /* browser couldn't reach Groq either — keep the key active and let the
           request pool discover its validity organically */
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
        addedById: user.id,
      },
    });
    invalidateGroqCache();

    return NextResponse.json({
      key: {
        id: created.id,
        label: created.label,
        masked: maskKey(created.keyValue),
        fingerprint: keyFingerprint(created.keyValue),
        isActive: created.isActive,
        createdAt: created.createdAt,
      },
      validation: valid
        ? { valid: true, modelCount }
        : { valid: false, reason: reason ?? "rejected" },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to add key";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/* DELETE: remove one of the user's own keys */
export async function DELETE(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  try {
    const id = new URL(req.url).searchParams.get("id") ?? "";
    const key = await db.aIKey.findUnique({ where: { id } });
    if (!key) return NextResponse.json({ error: "Key not found" }, { status: 404 });
    if (key.addedById !== user.id && !user.isAdmin) {
      return NextResponse.json({ error: "Not your key" }, { status: 403 });
    }
    await db.aIKey.delete({ where: { id } });
    invalidateGroqCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Failed to delete key";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
