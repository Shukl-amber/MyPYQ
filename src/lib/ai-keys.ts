import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { userAiKeys } from "@/db/schema";
import { decryptSecret, encryptSecret, maskApiKey } from "@/lib/crypto";
import { consumeAiQuota } from "@/lib/ai-guard";

export interface SanitizedAiKey {
  id: string;
  label: string;
  maskedKey: string;
  isActive: boolean;
  isEnabled: boolean;
  lastError: string | null;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export class AiQuotaError extends Error {
  status: number;
  constructor(message: string, status = 429) {
    super(message);
    this.status = status;
  }
}

function isRetriableKeyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("quota") ||
    msg.includes("rate limit") ||
    msg.includes("api_key_invalid") ||
    msg.includes("api key not valid") ||
    msg.includes("permission_denied") ||
    msg.includes("403") ||
    msg.includes("401")
  );
}

function sanitizeKeyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  // Strip anything resembling an AIza... API key
  return raw.replace(/AIza[0-9A-Za-z_-]{20,}/g, "AIza••••").slice(0, 240);
}

export async function getUserAiKeysSummary(userId: string): Promise<{
  keys: SanitizedAiKey[];
  activePersonalKey: SanitizedAiKey | null;
  hasSharedServerKey: boolean;
}> {
  const rows = await db
    .select({
      id: userAiKeys.id,
      label: userAiKeys.label,
      maskedKey: userAiKeys.maskedKey,
      isActive: userAiKeys.isActive,
      isEnabled: userAiKeys.isEnabled,
      lastError: userAiKeys.lastError,
      lastUsedAt: userAiKeys.lastUsedAt,
      createdAt: userAiKeys.createdAt,
    })
    .from(userAiKeys)
    .where(eq(userAiKeys.userId, userId))
    .orderBy(desc(userAiKeys.isActive), asc(userAiKeys.createdAt));

  const activePersonalKey =
    rows.find((k) => k.isActive && k.isEnabled) ?? null;

  return {
    keys: rows,
    activePersonalKey,
    hasSharedServerKey: Boolean(process.env.GEMINI_API_KEY),
  };
}

export async function addUserAiKey(params: {
  userId: string;
  label: string;
  apiKey: string;
  makeActive?: boolean;
}): Promise<SanitizedAiKey> {
  const cleanKey = params.apiKey.trim();
  const makeActive = params.makeActive ?? true;

  if (makeActive) {
    await db
      .update(userAiKeys)
      .set({ isActive: false })
      .where(eq(userAiKeys.userId, params.userId));
  }

  const [created] = await db
    .insert(userAiKeys)
    .values({
      userId: params.userId,
      label: params.label.trim(),
      encryptedKey: encryptSecret(cleanKey),
      maskedKey: maskApiKey(cleanKey),
      isActive: makeActive,
      isEnabled: true,
    })
    .returning({
      id: userAiKeys.id,
      label: userAiKeys.label,
      maskedKey: userAiKeys.maskedKey,
      isActive: userAiKeys.isActive,
      isEnabled: userAiKeys.isEnabled,
      lastError: userAiKeys.lastError,
      lastUsedAt: userAiKeys.lastUsedAt,
      createdAt: userAiKeys.createdAt,
    });

  return created;
}

export async function activateUserAiKey(
  userId: string,
  keyId: string
): Promise<boolean> {
  const [target] = await db
    .select({ id: userAiKeys.id })
    .from(userAiKeys)
    .where(and(eq(userAiKeys.id, keyId), eq(userAiKeys.userId, userId)))
    .limit(1);

  if (!target) return false;

  await db
    .update(userAiKeys)
    .set({ isActive: false })
    .where(eq(userAiKeys.userId, userId));

  await db
    .update(userAiKeys)
    .set({ isActive: true, isEnabled: true, lastError: null })
    .where(and(eq(userAiKeys.id, keyId), eq(userAiKeys.userId, userId)));

  return true;
}

export async function switchToSharedAiKey(userId: string): Promise<void> {
  await db
    .update(userAiKeys)
    .set({ isActive: false })
    .where(eq(userAiKeys.userId, userId));
}

export async function getDecryptedUserKey(
  userId: string,
  keyId: string
): Promise<string | null> {
  const [row] = await db
    .select({ encryptedKey: userAiKeys.encryptedKey })
    .from(userAiKeys)
    .where(and(eq(userAiKeys.id, keyId), eq(userAiKeys.userId, userId)))
    .limit(1);

  if (!row) return null;
  return decryptSecret(row.encryptedKey);
}

/**
 * Executes a Gemini task using the user's active personal API key if set,
 * automatically hot-swapping to backup enabled personal keys on quota/429 errors.
 * Falls back to the shared server GEMINI_API_KEY (enforcing dailyAiLimit)
 * only when no personal key is active.
 */
export async function runWithGeminiKey<T>(params: {
  userId: string;
  dailyAiLimit: number;
  action: string;
  fn: (apiKey: string) => Promise<T>;
}): Promise<{ result: T; keyUsed: { source: "personal" | "shared"; label: string } }> {
  const userKeys = await db
    .select()
    .from(userAiKeys)
    .where(
      and(eq(userAiKeys.userId, params.userId), eq(userAiKeys.isEnabled, true))
    )
    .orderBy(desc(userAiKeys.isActive), asc(userAiKeys.createdAt));

  const activePersonal = userKeys.find((k) => k.isActive);

  if (activePersonal) {
    const candidates = [
      activePersonal,
      ...userKeys.filter((k) => k.id !== activePersonal.id),
    ];

    let lastErr: unknown = null;

    for (const cand of candidates) {
      let plainKey: string;
      try {
        plainKey = decryptSecret(cand.encryptedKey);
      } catch (err) {
        lastErr = err;
        continue;
      }

      try {
        const result = await params.fn(plainKey);

        if (cand.id !== activePersonal.id) {
          // Auto hot-swap active flag to the working backup key
          await db
            .update(userAiKeys)
            .set({ isActive: false })
            .where(eq(userAiKeys.userId, params.userId));
        }

        await db
          .update(userAiKeys)
          .set({
            isActive: true,
            lastError: null,
            lastUsedAt: new Date(),
          })
          .where(eq(userAiKeys.id, cand.id));

        return {
          result,
          keyUsed: { source: "personal", label: cand.label },
        };
      } catch (err) {
        lastErr = err;
        const cleanErr = sanitizeKeyError(err);
        await db
          .update(userAiKeys)
          .set({ lastError: cleanErr })
          .where(eq(userAiKeys.id, cand.id));

        if (!isRetriableKeyError(err)) {
          throw new Error(cleanErr);
        }
      }
    }

    throw new AiQuotaError(
      `All enabled personal API keys failed or exhausted quota (${sanitizeKeyError(lastErr)}). Add or switch keys in AI Keys.`,
      429
    );
  }

  // No active personal key -> use shared server key with daily limit check
  const sharedKey = process.env.GEMINI_API_KEY;
  if (!sharedKey) {
    throw new AiQuotaError(
      "No shared GEMINI_API_KEY is configured and you have no active personal key. Add your Gemini API key in AI Keys.",
      400
    );
  }

  const quota = await consumeAiQuota(
    params.userId,
    params.dailyAiLimit,
    params.action
  );
  if (!quota.ok) {
    throw new AiQuotaError(
      `Shared daily AI limit reached (${quota.used}/${quota.limit}). Add or activate your own Gemini API key in AI Keys to continue without limits.`,
      429
    );
  }

  const result = await params.fn(sharedKey);
  return {
    result,
    keyUsed: { source: "shared", label: "Shared Server Key" },
  };
}
