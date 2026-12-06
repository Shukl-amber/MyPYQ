import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiUser } from "@/lib/session";
import { getAiUsageSummary } from "@/lib/ai-guard";
import {
  addUserAiKey,
  getUserAiKeysSummary,
  switchToSharedAiKey,
} from "@/lib/ai-keys";
import { testGeminiApiKey } from "@/lib/gemini";

const CreateKeySchema = z.object({
  label: z.string().trim().min(1, "Label is required").max(60),
  apiKey: z.string().trim().min(20, "Invalid Gemini API key").max(256),
  makeActive: z.boolean().optional().default(true),
  verifyFirst: z.boolean().optional().default(false),
});

export async function GET() {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const [summary, sharedQuota] = await Promise.all([
    getUserAiKeysSummary(authResult.user.id),
    getAiUsageSummary(authResult.user.id, authResult.user.dailyAiLimit),
  ]);

  return NextResponse.json({
    ...summary,
    sharedQuota,
  });
}

export async function POST(request: Request) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = CreateKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid API key input" },
      { status: 400 }
    );
  }

  const { label, apiKey, makeActive, verifyFirst } = parsed.data;

  if (verifyFirst) {
    const check = await testGeminiApiKey(apiKey);
    if (!check.ok) {
      return NextResponse.json(
        { error: check.error ?? "Key verification failed" },
        { status: 400 }
      );
    }
  }

  const created = await addUserAiKey({
    userId: authResult.user.id,
    label,
    apiKey,
    makeActive,
  });

  return NextResponse.json({ key: created }, { status: 201 });
}

export async function PATCH(request: Request) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  if (body?.action === "use_shared") {
    await switchToSharedAiKey(authResult.user.id);
    return NextResponse.json({ activeMode: "shared" });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
