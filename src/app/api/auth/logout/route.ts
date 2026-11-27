import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, destroySession, getSessionUser, logActivity } from "@/lib/auth";

export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const user = await getSessionUser(req);
  if (user) {
    await logActivity({ userId: user.id, action: "logout", detail: `signed out: ${user.username}` });
  }
  await destroySession(req);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
