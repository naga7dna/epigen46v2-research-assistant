/**
 * Authentication for epigen46 v2.
 *
 * - Username + password accounts stored in SQLite (Prisma)
 * - Passwords hashed with scrypt (node crypto, no external deps)
 * - DB-backed sessions delivered via an httpOnly cookie
 * - Auto-seed on first use:
 *     • an optional admin account configured through environment variables
 *     • an optional Groq key configured through the environment
 *     • a default catalog of Groq models (auto-switch capable)
 */

import { randomBytes, scryptSync, timingSafeEqual, createHash } from "crypto";
import { cookies } from "next/headers";
import { NextRequest } from "next/server";
import { db } from "./db";

export const SESSION_COOKIE = "epigen_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export const DEFAULT_GROQ_KEY = process.env.GROQ_API_KEY ?? "";

/* default Groq model catalog (admin can add/remove/toggle later) */
export const DEFAULT_GROQ_MODELS: { modelId: string; name: string }[] = [
  { modelId: "llama-3.3-70b-versatile", name: "Llama 3.3 70B Versatile" },
  { modelId: "openai/gpt-oss-120b", name: "GPT-OSS 120B" },
  { modelId: "llama-3.1-8b-instant", name: "Llama 3.1 8B Instant" },
  { modelId: "meta-llama/llama-4-scout-17b-16e-instruct", name: "Llama 4 Scout 17B" },
  { modelId: "qwen/qwen3-32b", name: "Qwen 3 32B" },
  { modelId: "gemma2-9b-it", name: "Gemma 2 9B" },
];

/* ------------------------------ password hash ----------------------------- */

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

/* --------------------------------- seeding -------------------------------- */

let seeded = false;

/** Idempotently seed environment-configured admin/key and default models. */
export async function ensureSeed(): Promise<void> {
  if (seeded) return;
  const adminUsername = process.env.ADMIN_USERNAME?.trim();
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (Boolean(adminUsername) !== Boolean(adminPassword)) {
    throw new Error("Set both ADMIN_USERNAME and ADMIN_PASSWORD to bootstrap an admin account.");
  }
  if (adminUsername && adminPassword) {
    if (adminUsername.length < 3 || adminUsername.length > 30) {
      throw new Error("ADMIN_USERNAME must be between 3 and 30 characters.");
    }
    if (!/^[a-zA-Z0-9_.-]+$/.test(adminUsername)) {
      throw new Error("ADMIN_USERNAME may contain only letters, numbers, dots, dashes, and underscores.");
    }
    if (adminPassword.length < 12) {
      throw new Error("ADMIN_PASSWORD must be at least 12 characters.");
    }
    await db.user.upsert({
      where: { username: adminUsername },
      create: {
        username: adminUsername,
        passwordHash: hashPassword(adminPassword),
        isAdmin: true,
      },
      update: { isAdmin: true },
    });
  }

  if (DEFAULT_GROQ_KEY) {
    const keyCount = await db.aIKey.count({ where: { provider: "groq" } });
    if (keyCount === 0) {
      await db.aIKey.create({
        data: {
          provider: "groq",
          keyValue: DEFAULT_GROQ_KEY,
          label: "Environment key",
          isActive: true,
        },
      });
    }
  }

  const modelCount = await db.modelConfig.count({ where: { provider: "groq" } });
  if (modelCount === 0) {
    await db.modelConfig.createMany({
      data: DEFAULT_GROQ_MODELS.map((m, i) => ({
        provider: "groq",
        modelId: m.modelId,
        name: m.name,
        enabled: true,
        sortOrder: i,
      })),
    });
  }

  if (adminUsername) {
    const admin = await db.user.findUnique({ where: { username: adminUsername } });
    if (admin) {
      const adminProject = await db.project.findFirst({
        where: { ownerUserId: admin.id },
      });
      if (!adminProject) {
        const legacyProjects = await db.project.findMany({
          where: { ownerUserId: null },
          select: { id: true },
          orderBy: { createdAt: "asc" },
        });
        if (legacyProjects.length > 0) {
          await db.project.updateMany({
            where: { ownerUserId: null },
            data: { ownerUserId: admin.id },
          });
          await db.project.update({
            where: { id: legacyProjects[0].id },
            data: { name: `${adminUsername}'s project` },
          });
        } else {
          await db.project.create({
            data: { name: `${adminUsername}'s project`, ownerUserId: admin.id },
          });
        }
      }
    }
  }
  seeded = true;
}

/* --------------------------------- sessions ------------------------------- */

export function newSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export async function createSession(userId: string): Promise<string> {
  const token = newSessionToken();
  await db.session.create({
    data: {
      token,
      userId,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });
  return token;
}

export type SessionUser = {
  id: string;
  username: string;
  isAdmin: boolean;
  preferredModel: string | null;
};

export async function getSessionUser(req: NextRequest): Promise<SessionUser | null> {
  try {
    const token =
      req.cookies.get(SESSION_COOKIE)?.value ??
      (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return null;
    const session = await db.session.findUnique({
      where: { token },
      include: { user: true },
    });
    if (!session) return null;
    if (session.expiresAt.getTime() < Date.now()) {
      await db.session.delete({ where: { id: session.id } }).catch(() => {});
      return null;
    }
    return {
      id: session.user.id,
      username: session.user.username,
      isAdmin: session.user.isAdmin,
      preferredModel: session.user.preferredModel,
    };
  } catch {
    return null;
  }
}

/** Session user or null — never throws. */
export async function maybeUser(req: NextRequest): Promise<SessionUser | null> {
  return getSessionUser(req);
}

export async function destroySession(req: NextRequest): Promise<void> {
  try {
    const token = req.cookies.get(SESSION_COOKIE)?.value;
    if (token) {
      await db.session.deleteMany({ where: { token } });
    }
  } catch {
    /* best effort */
  }
}

/* ------------------------------ activity log ------------------------------ */

export async function logActivity(opts: {
  userId: string;
  action: string;
  detail?: string;
  provider?: string;
  model?: string;
  autoSwitched?: boolean;
  tokensIn?: number;
  tokensOut?: number;
}): Promise<void> {
  try {
    await db.activityLog.create({
      data: {
        userId: opts.userId,
        action: opts.action,
        detail: opts.detail?.slice(0, 500) ?? null,
        provider: opts.provider ?? null,
        model: opts.model ?? null,
        autoSwitched: opts.autoSwitched ?? false,
        tokensIn: Math.round(opts.tokensIn ?? 0),
        tokensOut: Math.round(opts.tokensOut ?? 0),
      },
    });
    await db.user
      .update({ where: { id: opts.userId }, data: { lastActiveAt: new Date() } })
      .catch(() => {});
  } catch {
    /* best effort */
  }
}

/* ------------------------------ project scope ----------------------------- */

/**
 * The project a request operates on.
 *
 * Priority:
 *  1. the epigen_project cookie (set when the user creates / switches projects
 *     in the TopBar workspace dropdown) — only if it is owned by this user
 *  2. the user's most recently updated project (created on first use)
 *  3. the oldest shared project (anonymous requests)
 */
export async function getOrCreateUserProject(
  user: SessionUser | null
): Promise<{ id: string; name: string }> {
  if (user) {
    const cookieProjectId = (await cookies()).get("epigen_project")?.value ?? null;
    if (cookieProjectId) {
      const owned = await db.project.findFirst({
        where: { id: cookieProjectId, ownerUserId: user.id },
      });
      if (owned) return { id: owned.id, name: owned.name };
      /* stale cookie (deleted project / other user's) → fall through */
    }
    const project =
      (await db.project.findFirst({
        where: { ownerUserId: user.id },
        orderBy: { updatedAt: "desc" },
      })) ??
      (await db.project.create({
        data: { name: `${user.username}'s project`, ownerUserId: user.id },
      }));
    return { id: project.id, name: project.name };
  }
  let project = await db.project.findFirst({ orderBy: { createdAt: "asc" } });
  if (!project) project = await db.project.create({ data: { name: "Shared project" } });
  return { id: project.id, name: project.name };
}

/* ------------------------------ key masking ------------------------------- */

export function maskKey(key: string): string {
  if (key.length <= 12) return `${key.slice(0, 4)}…${key.slice(-4)}`;
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}

export function keyFingerprint(key: string): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 10);
}
