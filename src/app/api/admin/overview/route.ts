import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth";

export const maxDuration = 30;

/* GET: users + token consumption + recent activity — simple tables for the admin tab */
export async function GET(req: NextRequest) {
  const admin = await getSessionUser(req);
  if (!admin) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!admin.isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });

  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    include: {
      _count: { select: { activities: true, apiKeys: true } },
    },
  });

  const agg = await db.activityLog.groupBy({
    by: ["userId"],
    _sum: { tokensIn: true, tokensOut: true },
    _count: { _all: true },
  });
  const byUser = new Map(agg.map((a) => [a.userId, a]));

  const recent = await db.activityLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { user: { select: { username: true } } },
  });

  const totalTokensIn = agg.reduce((s, a) => s + (a._sum.tokensIn ?? 0), 0);
  const totalTokensOut = agg.reduce((s, a) => s + (a._sum.tokensOut ?? 0), 0);

  return NextResponse.json({
    users: users.map((u) => {
      const a = byUser.get(u.id);
      return {
        id: u.id,
        username: u.username,
        isAdmin: u.isAdmin,
        preferredModel: u.preferredModel,
        createdAt: u.createdAt,
        lastActiveAt: u.lastActiveAt,
        activityCount: u._count.activities,
        keyCount: u._count.apiKeys,
        tokensIn: a?._sum.tokensIn ?? 0,
        tokensOut: a?._sum.tokensOut ?? 0,
      };
    }),
    recent: recent.map((r) => ({
      id: r.id,
      username: r.user?.username ?? "?",
      action: r.action,
      detail: r.detail,
      provider: r.provider,
      model: r.model,
      autoSwitched: r.autoSwitched,
      tokensIn: r.tokensIn,
      tokensOut: r.tokensOut,
      createdAt: r.createdAt,
    })),
    summary: {
      totalUsers: users.length,
      totalActivities: recent.length >= 100 ? "100+" : agg.reduce((s, a) => s + a._count._all, 0),
      totalTokensIn,
      totalTokensOut,
    },
  });
}
