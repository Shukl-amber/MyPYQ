import "server-only";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { aiCache, aiUsageLogs } from "@/db/schema";

export function getTodayUtcDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function hashAiInput(action: string, payload: string | Buffer): string {
  return createHash("sha256")
    .update(action)
    .update(":")
    .update(payload)
    .digest("hex");
}

export async function getAiUsageSummary(userId: string, dailyLimit: number) {
  const today = getTodayUtcDate();
  const [row] = await db
    .select()
    .from(aiUsageLogs)
    .where(
      and(eq(aiUsageLogs.userId, userId), eq(aiUsageLogs.usageDate, today))
    )
    .limit(1);

  const used = row?.count ?? 0;
  return {
    used,
    limit: dailyLimit,
    remaining: Math.max(0, dailyLimit - used),
    date: today,
  };
}

export async function consumeAiQuota(
  userId: string,
  dailyLimit: number,
  action: string
): Promise<
  | { ok: true; used: number; remaining: number }
  | { ok: false; used: number; limit: number }
> {
  const today = getTodayUtcDate();
  const current = await getAiUsageSummary(userId, dailyLimit);
  if (current.used >= dailyLimit) {
    return { ok: false, used: current.used, limit: dailyLimit };
  }

  const [updated] = await db
    .insert(aiUsageLogs)
    .values({
      userId,
      usageDate: today,
      count: 1,
      lastAction: action,
    })
    .onConflictDoUpdate({
      target: [aiUsageLogs.userId, aiUsageLogs.usageDate],
      set: {
        count: sql`${aiUsageLogs.count} + 1`,
        lastAction: action,
        updatedAt: new Date(),
      },
    })
    .returning();

  const used = updated?.count ?? current.used + 1;
  return {
    ok: true,
    used,
    remaining: Math.max(0, dailyLimit - used),
  };
}

export async function getCachedAiResponse<T>(key: string): Promise<T | null> {
  const [row] = await db
    .select()
    .from(aiCache)
    .where(eq(aiCache.key, key))
    .limit(1);

  return row ? (row.responseJson as T) : null;
}

export async function setCachedAiResponse(
  key: string,
  action: string,
  responseJson: unknown
): Promise<void> {
  await db
    .insert(aiCache)
    .values({
      key,
      action,
      responseJson,
    })
    .onConflictDoUpdate({
      target: aiCache.key,
      set: {
        responseJson,
      },
    });
}
