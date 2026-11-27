import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  ensureSeed,
  hashPassword,
  logActivity,
} from "@/lib/auth";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  try {
    await ensureSeed();
    const body = (await req.json()) as { username?: string; password?: string };
    const username = (body.username ?? "").trim();
    const password = body.password ?? "";

    if (!username || !password) {
      return NextResponse.json(
        { error: "Username and password are required." },
        { status: 400 }
      );
    }
    if (username.length < 3 || username.length > 30) {
      return NextResponse.json(
        { error: "Username must be 3-30 characters." },
        { status: 400 }
      );
    }
    if (!/^[a-zA-Z0-9_.-]+$/.test(username)) {
      return NextResponse.json(
        { error: "Username can only contain letters, numbers, dots, dashes, underscores." },
        { status: 400 }
      );
    }
    if (password.length < 4) {
      return NextResponse.json(
        { error: "Password must be at least 4 characters." },
        { status: 400 }
      );
    }

    const existing = await db.user.findUnique({ where: { username } });
    if (existing) {
      return NextResponse.json(
        { error: "That username is already taken." },
        { status: 409 }
      );
    }

    const user = await db.user.create({
      data: {
        username,
        passwordHash: hashPassword(password),
        isAdmin: false,
      },
    });

    /* each user gets their own project workspace */
    await db.project.create({
      data: { name: `${username}'s project`, ownerUserId: user.id },
    });

    const token = await createSession(user.id);
    await logActivity({ userId: user.id, action: "signup", detail: `account created: ${username}` });

    const res = NextResponse.json({
      user: {
        id: user.id,
        username: user.username,
        isAdmin: user.isAdmin,
        preferredModel: user.preferredModel,
      },
    });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_MS / 1000,
    });
    return res;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Signup failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
