import { NextResponse } from "next/server";
import { z } from "zod";
import { getApiUser } from "@/lib/session";
import { getDecryptedUserKey } from "@/lib/ai-keys";
import { testGeminiApiKey } from "@/lib/gemini";

const TestKeySchema = z.object({
  keyId: z.string().optional(),
  apiKey: z.string().optional(),
});

export async function POST(request: Request) {
  const authResult = await getApiUser();
  if (!authResult.ok) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  const body = await request.json().catch(() => null);
  const parsed = TestKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  let keyToTest = parsed.data.apiKey?.trim() || "";
  if (parsed.data.keyId) {
    keyToTest =
      (await getDecryptedUserKey(authResult.user.id, parsed.data.keyId)) ?? "";
  }

  if (!keyToTest) {
    return NextResponse.json(
      { error: "API key not found or empty." },
      { status: 400 }
    );
  }

  const result = await testGeminiApiKey(keyToTest);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
