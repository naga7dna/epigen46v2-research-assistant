import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { ensureSeed, getSessionUser, keyFingerprint, maskKey } from "@/lib/auth";

export const maxDuration = 30;

export async function GET(req: NextRequest) {
  await ensureSeed();
  const user = await getSessionUser(req);
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  /* enabled models for the selector — the always-available built-in GLM model
     is appended so every user can switch between Groq and GLM */
  const models = await db.modelConfig.findMany({
    where: { enabled: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  /* the user's own added Groq keys (masked) */
  const ownKeys = await db.aIKey.findMany({
    where: { addedById: user.id },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    user,
    models: [
      ...models.map((m) => ({
        id: m.id,
        modelId: m.modelId,
        name: m.name,
        provider: m.provider,
      })),
      {
        id: "glm-builtin",
        modelId: "glm-4.6",
        name: "GLM 4.6 (built-in)",
        provider: "glm",
      },
    ],
    ownKeys: ownKeys.map((k) => ({
      id: k.id,
      label: k.label,
      masked: maskKey(k.keyValue),
      fingerprint: keyFingerprint(k.keyValue),
      isActive: k.isActive,
      createdAt: k.createdAt,
    })),
  });
}
