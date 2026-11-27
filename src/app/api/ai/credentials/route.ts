import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export const maxDuration = 30;

/**
 * GET: Groq credentials for the SIGNED-IN user's browser.
 *
 * The hosting server cannot reach api.groq.com (its egress IP is blocked by
 * Groq's CDN), so Groq calls are executed in the user's browser
 * (src/lib/client-ai.ts). This endpoint hands that browser module the active
 * keys (the user's own keys first, then the shared/admin ones) and the enabled
 * model catalog, plus the user's preferred model so the client tries it first.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  try {
    const [ownKeys, adminKeys, models] = await Promise.all([
      db.aIKey.findMany({
        where: { provider: "groq", isActive: true, addedById: user.id },
        orderBy: { createdAt: "asc" },
        select: { keyValue: true },
      }),
      db.aIKey.findMany({
        where: { provider: "groq", isActive: true },
        orderBy: { createdAt: "asc" },
        select: { keyValue: true, addedById: true },
      }),
      db.modelConfig.findMany({
        where: { provider: "groq", enabled: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        select: { modelId: true },
      }),
    ]);

    /* order: the user's own keys first, then every other active key (admin /
       seeded / other users' shared keys) in the order they were added */
    const mine = new Set(ownKeys.map((k) => k.keyValue));
    const keys = [
      ...ownKeys.map((k) => k.keyValue),
      ...adminKeys.map((k) => k.keyValue).filter((k) => !mine.has(k)),
    ].filter((v, i, arr) => arr.indexOf(v) === i); // dedupe

    return NextResponse.json({
      keys,
      models: models.map((m) => m.modelId),
      preferredModel: user.preferredModel,
    });
  } catch {
    return NextResponse.json({ keys: [], models: [], preferredModel: null });
  }
}
